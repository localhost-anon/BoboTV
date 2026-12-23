import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEmbedUrl } from "../js/player.js";

test("buildEmbedUrl locks down related videos and autoplays", () => {
  const url = buildEmbedUrl("vid1");
  // Use the cookie-sharing youtube.com host (not youtube-nocookie.com): the
  // nocookie domain withholds the visitor cookie YouTube's anti-bot check
  // looks for, which made logged-out TV playback hit "confirm you're not a bot".
  assert.match(url, /www\.youtube\.com\/embed\/vid1/);
  assert.doesNotMatch(url, /nocookie/);
  assert.match(url, /rel=0/);
  assert.match(url, /autoplay=1/);
});

test("buildEmbedUrl adds playlist + loop for auto-play through a channel", () => {
  const url = buildEmbedUrl("a2", ["a2", "a3", "a1"]);
  assert.match(url, /embed\/a2/);
  assert.match(url, /playlist=a2%2Ca3%2Ca1/);
  assert.match(url, /loop=1/);
});

test("buildEmbedUrl omits playlist when only the clicked video exists", () => {
  const url = buildEmbedUrl("solo", ["solo"]);
  assert.doesNotMatch(url, /playlist=/);
  assert.doesNotMatch(url, /loop=1/);
});

import { buildPlayerVars } from "../js/player.js";

test("buildPlayerVars adds playlist+loop for a multi-video channel", () => {
  const v = buildPlayerVars(["a", "b", "c"]);
  assert.equal(v.playlist, "a,b,c");
  assert.equal(v.loop, "1");
  assert.equal(v.rel, "0");
  assert.equal(v.autoplay, "1");
});

test("buildPlayerVars omits playlist+loop for a lone video", () => {
  const v = buildPlayerVars(["solo"]);
  assert.equal(v.playlist, undefined);
  assert.equal(v.loop, undefined);
});

test("buildPlayerVars sets origin when provided, omits it otherwise", () => {
  const withOrigin = buildPlayerVars(["solo"], "https://bobotv.pscloud.dev");
  assert.equal(withOrigin.origin, "https://bobotv.pscloud.dev");
  const without = buildPlayerVars(["solo"]);
  assert.equal(without.origin, undefined);
});

test("only valid whole-second offsets reach the player", () => {
  assert.equal(buildPlayerVars(["a","b"], "https://example.org", 73.9).start, 73);
  for (const value of [undefined, 0, -2, Infinity, NaN]) {
    assert.equal(buildPlayerVars(["a"], "", value).start, undefined);
  }
});

// A minimal DOM so openPlayer can run under node.
function fakeDom() {
  function el() {
    return {
      style: {}, children: [], innerHTML: "", textContent: "", className: "",
      classList: {
        set: new Set(),
        add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); }
      },
      appendChild(child) { this.children.push(child); return child; },
      setAttribute() {}, removeAttribute() {}, addEventListener() {}
    };
  }
  const players = [];
  globalThis.document = { createElement: el };
  globalThis.window = {
    location: { origin: "https://example.org" },
    YT: { Player: class {
      constructor(node, options) { this.events = options.events; this.state = -1; players.push(this); }
      emit(data) { this.state = data; this.events.onStateChange({ data, target: this }); }
      getPlayerState() { return this.state; }
      getVideoData() { return { video_id: "a" }; }
      getCurrentTime() { return 5; }
      getDuration() { return 200; }
      destroy() { this.destroyed = true; }
    } }
  };
  return { container: el(), players };
}

test("a video that never starts times out after 15 seconds", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { openPlayer, closePlayer } = await import("../js/player.js");
  const dom = fakeDom();
  let errors = 0;
  openPlayer(dom.container, "a", ["a"], { onError() { errors++; } });
  await Promise.resolve();
  dom.players[0].emit(3);
  t.mock.timers.tick(15000);
  assert.equal(errors, 1);
  closePlayer(dom.container);
});

test("buffering after the video has started does not time out", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { openPlayer, closePlayer } = await import("../js/player.js");
  const dom = fakeDom();
  let errors = 0;
  openPlayer(dom.container, "a", ["a"], { onError() { errors++; } });
  await Promise.resolve();
  dom.players[0].emit(1);
  dom.players[0].emit(3);
  t.mock.timers.tick(60000);
  assert.equal(errors, 0);
  assert.equal(dom.players[0].destroyed, undefined);
  closePlayer(dom.container);
});

test("buildPlayerVars asks the embed for English", () => {
  assert.equal(buildPlayerVars(["a"]).hl, "en");
});

function findLoader(container) {
  return container.children.find((c) => /bt-vloader/.test(c.className));
}
function titleOf(container) {
  return findLoader(container).children[2].children[2].textContent;
}

test("the loading screen shows the picked video until it plays", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { openPlayer, closePlayer } = await import("../js/player.js");
  const dom = fakeDom();
  openPlayer(dom.container, "a", ["a", "b"], {
    video: { id: "a", title: "Dino Song", thumbnail: "https://i.ytimg.com/a.jpg" },
    upNext: [{ id: "a", title: "Dino Song" }, { id: "b", title: "Bath Song", thumbnail: "t-b" }]
  });
  const loader = findLoader(dom.container);
  assert.ok(loader, "the player has a loading screen");
  assert.equal(loader.classList.contains("hidden"), false, "visible right after selecting");
  assert.equal(titleOf(dom.container), "Dino Song");
  assert.equal(loader.children[0].src, "https://i.ytimg.com/a.jpg");
  await Promise.resolve();
  dom.players[0].emit(3);
  assert.equal(loader.classList.contains("hidden"), false, "still visible while buffering");
  dom.players[0].emit(1);
  assert.equal(loader.classList.contains("hidden"), true, "hidden once the video plays");
  closePlayer(dom.container);
});

test("the loading screen shows the next video when auto-play moves on", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { openPlayer, closePlayer } = await import("../js/player.js");
  const dom = fakeDom();
  openPlayer(dom.container, "a", ["a", "b"], {
    video: { id: "a", title: "Dino Song" },
    upNext: [{ id: "a", title: "Dino Song" }, { id: "b", title: "Bath Song", thumbnail: "t-b" }]
  });
  const loader = findLoader(dom.container);
  await Promise.resolve();
  dom.players[0].emit(1);
  dom.players[0].emit(0);
  assert.equal(loader.classList.contains("hidden"), false, "visible between videos");
  assert.equal(titleOf(dom.container), "Bath Song");
  assert.equal(loader.children[0].src, "t-b");
  dom.players[0].emit(1);
  assert.equal(loader.classList.contains("hidden"), true);
  closePlayer(dom.container);
});

test("the loading screen steps aside when the player waits for a tap", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { openPlayer, closePlayer } = await import("../js/player.js");
  const dom = fakeDom();
  openPlayer(dom.container, "a", ["a"], { video: { id: "a", title: "Dino Song" } });
  await Promise.resolve();
  dom.players[0].emit(5);
  assert.equal(findLoader(dom.container).classList.contains("hidden"), true);
  closePlayer(dom.container);
});

// Fake Image: each probe waits until the test answers it with a width or an error.
function fakeImages() {
  const probes = [];
  globalThis.Image = class { constructor() { probes.push(this); } };
  return probes;
}
function answer(probe, width) {
  if (width) { probe.naturalWidth = width; probe.onload(); } else probe.onerror();
}

test("the loader swaps in the HD image when it arrives", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const probes = fakeImages();
  const { openPlayer, closePlayer, hdThumbnails } = await import("../js/player.js");
  const dom = fakeDom();
  openPlayer(dom.container, "abc", ["abc"], { video: { id: "abc", title: "T", thumbnail: "small.jpg" } });
  const img = findLoader(dom.container).children[0];
  assert.equal(img.src, "small.jpg", "the small thumbnail shows at once");
  assert.equal(probes[0].src, hdThumbnails("abc")[0]);
  answer(probes[0], 1280);
  assert.equal(img.src, "https://i.ytimg.com/vi_webp/abc/maxresdefault.webp");
  closePlayer(dom.container);
  delete globalThis.Image;
});

test("the loader keeps the stored thumbnail when no HD image exists", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const probes = fakeImages();
  const { openPlayer, closePlayer } = await import("../js/player.js");
  const dom = fakeDom();
  openPlayer(dom.container, "abc", ["abc"], { video: { id: "abc", title: "T", thumbnail: "small.jpg" } });
  const img = findLoader(dom.container).children[0];
  answer(probes[0], 120);        // 404 placeholder image: too small
  assert.equal(probes.length, 2, "tries hq720 next");
  answer(probes[1], 0);          // error
  assert.equal(img.src, "small.jpg");
  closePlayer(dom.container);
  delete globalThis.Image;
});

test("a late HD image for an earlier video is ignored", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const probes = fakeImages();
  const { openPlayer, closePlayer } = await import("../js/player.js");
  const dom = fakeDom();
  openPlayer(dom.container, "a", ["a", "b"], {
    video: { id: "a", thumbnail: "a.jpg" },
    upNext: [{ id: "a" }, { id: "b", thumbnail: "b.jpg" }]
  });
  const img = findLoader(dom.container).children[0];
  await Promise.resolve();
  dom.players[0].emit(1);        // a plays: loader hidden
  dom.players[0].emit(0);        // a ends: loader shows b
  answer(probes[0], 1280);       // a's HD image arrives late
  assert.equal(img.src, "b.jpg");
  answer(probes[1], 1280);       // b's HD image
  assert.equal(img.src, "https://i.ytimg.com/vi_webp/b/maxresdefault.webp");
  closePlayer(dom.container);
  delete globalThis.Image;
});

test("the paused overlay says Tap to play on touch-only screens and Press OK elsewhere", async () => {
  const { pausedLabel } = await import("../js/player.js");
  const win = (touch) => ({ matchMedia: (q) => ({ matches: touch && q === "(hover: none) and (pointer: coarse)" }) });
  assert.equal(pausedLabel(win(true)), "Tap to play");
  assert.equal(pausedLabel(win(false)), "Press OK to play");
  assert.equal(pausedLabel(null), "Press OK to play");
  assert.equal(pausedLabel({}), "Press OK to play");
});

test("failureReason names the cause of a failed start", async () => {
  const { failureReason } = await import("../js/player.js");
  assert.equal(failureReason("yt", 150), "yt_150");
  assert.equal(failureReason("yt", "<b>"), "yt_unknown");
  assert.equal(failureReason("timeout", null, "buffering"), "timeout_buffering");
  assert.equal(failureReason("timeout", null, "Bad Stage"), "timeout_start");
  assert.equal(failureReason("autoplay_blocked"), "autoplay_blocked");
  assert.equal(failureReason({}), "unknown");
});

test("onError gets the reason and stage of a failure", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { openPlayer, closePlayer } = await import("../js/player.js");
  const dom = fakeDom();
  const got = [];
  openPlayer(dom.container, "a", ["a"], { onError(id, snapshot, info) { got.push(info); } });
  await Promise.resolve();
  dom.players[0].events.onError({ data: 150 });
  assert.equal(got.length, 1);
  assert.equal(got[0].reason, "yt_150");
  assert.equal(got[0].stage, "player");

  openPlayer(dom.container, "a", ["a"], { onError(id, snapshot, info) { got.push(info); } });
  await Promise.resolve();
  dom.players[1].emit(3);
  t.mock.timers.tick(15000);
  assert.equal(got[1].reason, "timeout_buffering");
  assert.equal(got[1].lastState, "3");
  closePlayer(dom.container);
});
