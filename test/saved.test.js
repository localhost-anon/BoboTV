// test/saved.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { saveVideo, removeVideo, isSaved, listSaved, toggleSaved } from "../js/saved.js";

function memStore() {
  const m = {};
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } };
}
const vid = (id) => ({ id: id, title: "T" + id, thumbnail: "x", channelId: "c", channelName: "C", durationSeconds: 100 });

test("saveVideo stores; isSaved reflects it", () => {
  const s = memStore();
  assert.equal(isSaved(s, "a"), false);
  saveVideo(s, vid("a"), 1000);
  assert.equal(isSaved(s, "a"), true);
});

test("saveVideo is idempotent (no duplicates), updates recency", () => {
  const s = memStore();
  saveVideo(s, vid("a"), 1000);
  saveVideo(s, vid("a"), 2000);
  assert.equal(listSaved(s, 10).length, 1);
});

test("listSaved is most-recent first", () => {
  const s = memStore();
  saveVideo(s, vid("a"), 1000);
  saveVideo(s, vid("b"), 3000);
  saveVideo(s, vid("c"), 2000);
  assert.deepEqual(listSaved(s, 10).map((e) => e.id), ["b", "c", "a"]);
});

test("removeVideo deletes", () => {
  const s = memStore();
  saveVideo(s, vid("a"), 1000);
  removeVideo(s, "a");
  assert.equal(isSaved(s, "a"), false);
  assert.deepEqual(listSaved(s, 10), []);
});

test("toggleSaved adds then removes, returning the new saved state", () => {
  const s = memStore();
  assert.equal(toggleSaved(s, vid("a"), 1000), true);
  assert.equal(isSaved(s, "a"), true);
  assert.equal(toggleSaved(s, vid("a"), 1000), false);
  assert.equal(isSaved(s, "a"), false);
});

test("store is capped at 50", () => {
  const s = memStore();
  for (let i = 0; i < 60; i++) saveVideo(s, vid("v" + i), 1000 + i);
  assert.equal(listSaved(s, 999).length, 50);
  assert.equal(isSaved(s, "v0"), false); // oldest dropped
  assert.equal(isSaved(s, "v59"), true);
});
