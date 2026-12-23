import { test } from "node:test";
import assert from "node:assert/strict";
import { isBlockedReply, showBlocked, REVIEW_MAX } from "../js/blocked.js";
import { createReporter, platformOf } from "../js/report.js";

// A small DOM: enough for the blocked screen.
function fakeDoc() {
  const listeners = [];
  const doc = {
    activeElement: null,
    listeners,
    createElement(tag) {
      const el = {
        tag, className: "", textContent: "", innerHTML: "", value: "", disabled: false, type: "",
        attrs: {}, children: [], handlers: {},
        classList: {
          set: new Set(),
          add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); }
        },
        setAttribute(k, v) { this.attrs[k] = v; },
        appendChild(c) { this.children.push(c); return c; },
        addEventListener(t, f) { this.handlers[t] = f; },
        focus() { doc.activeElement = el; },
        click() { if (this.handlers.click) this.handlers.click(); }
      };
      return el;
    },
    addEventListener(t, f) { listeners.push(f); }
  };
  return doc;
}
function walk(el, out) { out.push(el); (el.children || []).forEach((c) => walk(c, out)); return out; }
const flush = () => new Promise((r) => setTimeout(r, 0));

test("only a 403 with error blocked counts as blocked", () => {
  assert.equal(isBlockedReply(403, { error: "blocked" }), true);
  assert.equal(isBlockedReply(403, { error: "not_followed" }), false);
  assert.equal(isBlockedReply(401, { error: "blocked" }), false);
  assert.equal(isBlockedReply(403, null), false);
});

test("a blocked reply shows the blocked screen with a review button that sends the note", async () => {
  const doc = fakeDoc();
  const root = doc.createElement("div");
  root.classList.add("hidden");
  const sent = [];
  const ui = showBlocked({ root, doc, review: "none", sendReview: async (m) => { sent.push(m); return { ok: true, status: 200, body: { ok: true, alreadySent: false } }; } });
  assert.equal(root.classList.contains("hidden"), false, "the screen is shown");
  const all = walk(root, []);
  assert.ok(all.some((e) => e.textContent === "This device is blocked"));
  assert.equal(ui.button.textContent, "Ask for a review");
  assert.equal(doc.activeElement, ui.button, "the remote starts on the button");
  assert.equal(ui.note.attrs.maxlength, String(REVIEW_MAX));

  ui.note.value = "We are a real family";
  ui.button.click();
  await flush();
  assert.deepEqual(sent, ["We are a real family"]);
  assert.equal(ui.button.disabled, true);
  assert.equal(ui.button.textContent, "Review requested");
  assert.match(ui.status.textContent, /look at it soon/);
});

test("a device that already asked sees that, and a failed send can be tried again", async () => {
  const doc = fakeDoc();
  const done = showBlocked({ root: doc.createElement("div"), doc, review: "sent", sendReview: async () => ({ ok: true }) });
  assert.equal(done.button.disabled, true);
  assert.match(done.status.textContent, /already have your review request/);

  const doc2 = fakeDoc();
  const ui = showBlocked({ root: doc2.createElement("div"), doc: doc2, review: "none", sendReview: async () => ({ ok: false, status: 429, body: { error: "too_many_requests" } }) });
  ui.button.click();
  await flush();
  assert.equal(ui.button.disabled, false);
  assert.match(ui.status.textContent, /Too many requests/);
});

test("Back does nothing on the blocked screen", () => {
  const doc = fakeDoc();
  showBlocked({ root: doc.createElement("div"), doc, review: "none", sendReview: async () => ({ ok: true }) });
  let prevented = false;
  doc.listeners[0]({ keyCode: 10009, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
});

test("the error reporter sends the type only, once per 10 minutes, at most 10 per launch", () => {
  const bodies = [];
  let t = 0;
  const report = createReporter({ send: (b) => { bodies.push(b); return Promise.resolve(); }, platform: platformOf("tv"), version: "1.1.0", now: () => t });
  assert.equal(report("player_error", "player"), true);
  assert.deepEqual(bodies[0], { type: "player_error", screen: "player", platform: "tizen", version: "1.1.0" });
  assert.equal(report("player_error", "player"), false, "same error within 10 minutes is not sent again");
  t += 10 * 60 * 1000;
  assert.equal(report("player_error", "player"), true);
  assert.equal(report("Not a type"), false);
  for (let i = 0; i < 20; i++) report("e" + i, "home");
  assert.equal(bodies.length, 10);
  assert.equal(platformOf("and"), "android");
  assert.equal(platformOf("web"), "web");
  assert.equal(platformOf("atv"), "androidtv");
});

test("the reporter keeps the last 20 errors for a sent report", async () => {
  const { createReporter, recentErrors } = await import("../js/report.js");
  const data = {};
  const storage = { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = v; } };
  let t = Date.parse("2026-12-23T10:00:00Z");
  const report = createReporter({ send: () => Promise.resolve(), now: () => t, storage });
  for (let i = 0; i < 25; i++) { report("err_" + i, "home"); t += 1000; }
  const list = recentErrors(storage);
  assert.equal(list.length, 20, "only the last 20 are kept, sent or not");
  assert.equal(list[0].type, "err_5");
  assert.equal(list[19].type, "err_24");
});

test("buildDiag holds the failure and device details and no watch data", async () => {
  const { buildDiag } = await import("../js/report.js");
  const body = buildDiag("playback",
    { platform: "tizen", version: "1.1.0", userAgent: "UA", width: 1920, height: 1080, screenWidth: 1920, screenHeight: 1080, dpr: 1, online: true, connection: "wifi", screen: "player", recent: [{ type: "x" }] },
    { reason: "yt_150", stage: "player", videoId: "abc", title: "Dino", channelName: "Dinos", elapsedMs: 900, attempts: 2 });
  assert.equal(body.kind, "playback");
  assert.equal(body.reason, "yt_150");
  assert.equal(body.viewport, "1920x1080");
  assert.equal(body.attempts, 2);
  assert.equal(body.note, undefined);
  const fb = buildDiag("other", {}, null, "Sound is low");
  assert.equal(fb.kind, "feedback");
  assert.equal(fb.note, "Sound is low");
  assert.equal(fb.reason, undefined);
});
