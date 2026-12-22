import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTile } from "../js/feed.js";

test("buildTile produces focusable tile carrying the video id and title", () => {
  const video = { id: "vid1", title: "Counting", thumbnail: "http://t/1.jpg",
    publishedAt: "", channelName: "Alphablocks" };
  const html = buildTile(video);
  assert.match(html, /data-video-id="vid1"/);
  assert.match(html, /tabindex="0"/);
  assert.match(html, /Counting/);
  assert.match(html, /http:\/\/t\/1\.jpg/);
});

test("buildTile shows a duration badge when durationSeconds is set", () => {
  const video = { id: "v", title: "T", thumbnail: "t.jpg", channelName: "C", durationSeconds: 754 };
  const html = buildTile(video);
  assert.match(html, /tile__dur/);
  assert.match(html, /12:34/);
});

test("buildTile omits the duration badge when no duration", () => {
  const video = { id: "v", title: "T", thumbnail: "t.jpg", channelName: "C" };
  const html = buildTile(video);
  assert(!html.includes("tile__dur"), "no badge without durationSeconds");
});

test("buildTile escapes HTML in video title", () => {
  const video = { id: "vid2", title: "<script>alert(1)</script>", thumbnail: "http://t/2.jpg",
    publishedAt: "", channelName: "Test Channel" };
  const html = buildTile(video);
  assert(!html.includes("<script>"), "HTML should not contain literal <script> tag");
  assert(html.includes("&lt;script&gt;"), "HTML should contain escaped &lt;script&gt;");
});

import { channelTone } from "../js/feed.js";

test("channelTone gives the same tone for the same channel every time", () => {
  assert.equal(channelTone("UCabc123"), channelTone("UCabc123"));
});

test("channelTone stays inside the six-tone palette", () => {
  ["UCa", "UCb", "UCzzzzzzzzzzzzzzzzzzzzzz", "Alphablocks", ""].forEach((key) => {
    const tone = channelTone(key);
    assert.ok(Number.isInteger(tone) && tone >= 0 && tone < 6, key + " -> " + tone);
  });
});

test("channelTone spreads different channels over more than one tone", () => {
  const tones = new Set(["UC1", "UC2", "UC3", "UC4", "UC5", "UC6", "UC7", "UC8"].map((k) => channelTone(k)));
  assert.ok(tones.size >= 3);
});

test("buildTile tags the channel pill with the channel's tone", () => {
  const video = { id: "v", title: "T", thumbnail: "t.jpg", channelName: "C", channelId: "UCabc123" };
  assert.match(buildTile(video), new RegExp('class="tile__channel tile__channel--t' + channelTone("UCabc123") + '"'));
});

test("buildTile falls back to the channel name when there is no channel id", () => {
  const video = { id: "v", title: "T", thumbnail: "t.jpg", channelName: "Alphablocks" };
  assert.match(buildTile(video), new RegExp("tile__channel--t" + channelTone("Alphablocks")));
});

test("buildTile marks a 4:3 sddefault thumbnail for cropping", async () => {
  const { isLetterboxed } = await import("../js/feed.js");
  const sd = { id: "v", title: "T", thumbnail: "https://i.ytimg.com/vi/v/sddefault.jpg", channelName: "C" };
  const mq = { id: "v", title: "T", thumbnail: "https://i.ytimg.com/vi/v/mqdefault.jpg", channelName: "C" };
  assert.match(buildTile(sd), /<img src="[^"]+sddefault\.jpg" class="thumb--sd"/);
  assert.doesNotMatch(buildTile(mq), /thumb--sd/);
  assert.equal(isLetterboxed("https://i.ytimg.com/vi_webp/v/sddefault.webp"), true);
  assert.equal(isLetterboxed(""), false);
  assert.equal(isLetterboxed(undefined), false);
});
