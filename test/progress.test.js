// test/progress.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { recordProgress, listProgress, getProgress } from "../js/progress.js";

function memStore() {
  const m = {};
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } };
}
const vid = (id) => ({ id: id, title: "T" + id, thumbnail: "x", channelId: "c", channelName: "C", durationSeconds: 100 });

test("recordProgress stores an entry retrievable by id", () => {
  const s = memStore();
  recordProgress(s, vid("a"), 30, 1000);
  const e = getProgress(s, "a");
  assert.equal(e.video.id, "a");
  assert.equal(e.positionSeconds, 30);
});

test("recordProgress upserts (updates position + recency, no duplicate)", () => {
  const s = memStore();
  recordProgress(s, vid("a"), 10, 1000);
  recordProgress(s, vid("a"), 55, 2000);
  const list = listProgress(s, 10);
  assert.equal(list.length, 1);
  assert.equal(list[0].positionSeconds, 55);
});

test("listProgress returns most-recent first", () => {
  const s = memStore();
  recordProgress(s, vid("a"), 5, 1000);
  recordProgress(s, vid("b"), 5, 3000);
  recordProgress(s, vid("c"), 5, 2000);
  assert.deepEqual(listProgress(s, 10).map((e) => e.video.id), ["b", "c", "a"]);
});

test("listProgress respects the limit", () => {
  const s = memStore();
  for (let i = 0; i < 5; i++) recordProgress(s, vid("v" + i), 5, 1000 + i);
  assert.equal(listProgress(s, 3).length, 3);
});

test("store is capped (oldest dropped beyond cap)", () => {
  const s = memStore();
  for (let i = 0; i < 40; i++) recordProgress(s, vid("v" + i), 5, 1000 + i);
  const all = listProgress(s, 999);
  assert.equal(all.length, 30);
  assert.equal(all[0].video.id, "v39"); // newest kept
  assert.equal(getProgress(s, "v0"), null); // oldest dropped
});

test("getProgress returns null for unknown / empty store", () => {
  const s = memStore();
  assert.equal(getProgress(s, "nope"), null);
  assert.deepEqual(listProgress(s, 5), []);
});

// --- Continue watching = interrupted partway only ---
import { isInterrupted, listInterrupted } from "../js/progress.js";

test("isInterrupted: partway through, not finished → true", () => {
  assert.equal(isInterrupted({ video: vid("a"), positionSeconds: 40, finished: false }), true);
});

test("isInterrupted: explicitly finished → false", () => {
  assert.equal(isInterrupted({ video: vid("a"), positionSeconds: 40, finished: true }), false);
});

test("isInterrupted: never really started (position 0) → false", () => {
  assert.equal(isInterrupted({ video: vid("a"), positionSeconds: 0 }), false);
});

test("isInterrupted: stopped in the closing seconds counts as finished", () => {
  // vid duration = 100s; within the end margin (credits) → not interrupted
  assert.equal(isInterrupted({ video: vid("a"), positionSeconds: 97 }), false);
  assert.equal(isInterrupted({ video: vid("a"), positionSeconds: 60 }), true);
});

test("isInterrupted: unknown duration falls back to the finished flag", () => {
  const v = { id: "x", title: "X" };
  assert.equal(isInterrupted({ video: v, positionSeconds: 500 }), true);
  assert.equal(isInterrupted({ video: v, positionSeconds: 500, finished: true }), false);
});

test("recordProgress stores the finished flag and a later finish flips it", () => {
  const s = memStore();
  recordProgress(s, vid("a"), 30, 1000);
  assert.equal(getProgress(s, "a").finished, false);
  recordProgress(s, vid("a"), 100, 2000, { finished: true });
  assert.equal(getProgress(s, "a").finished, true);
});

test("listInterrupted excludes finished videos, keeps partial ones, newest first", () => {
  const s = memStore();
  recordProgress(s, vid("done"), 100, 3000, { finished: true });
  recordProgress(s, vid("half"), 50, 2000);
  recordProgress(s, vid("start"), 0, 4000);
  recordProgress(s, vid("half2"), 20, 1000);
  assert.deepEqual(listInterrupted(s).map((e) => e.video.id), ["half", "half2"]);
  assert.deepEqual(listInterrupted(s, 1).map((e) => e.video.id), ["half"]);
});

import { removeProgress } from "../js/progress.js";

test("removeProgress drops only that video and its position", () => {
  const s = memStore();
  recordProgress(s, { id: "a" }, 10, 1);
  recordProgress(s, { id: "b" }, 20, 2);
  assert.equal(removeProgress(s, "a"), true);
  assert.equal(getProgress(s, "a"), null);
  assert.equal(getProgress(s, "b").positionSeconds, 20);
});

test("removeProgress with an unknown id leaves the list unchanged", () => {
  const s = memStore();
  recordProgress(s, { id: "a" }, 10, 1);
  const before = s.getItem("bobotv.progress");
  assert.equal(removeProgress(s, "zzz"), false);
  assert.equal(removeProgress(s, ""), false);
  assert.equal(s.getItem("bobotv.progress"), before);
});
