import { test } from "node:test";
import assert from "node:assert/strict";
import { channelPlaylist } from "../js/playlist.js";

const pools = [
  [{ id: "a1" }, { id: "a2" }, { id: "a3" }], // channel A
  [{ id: "b1" }, { id: "b2" }]                // channel B
];

test("rotates the clicked video's channel so it plays first", () => {
  assert.deepEqual(channelPlaylist(pools, "a2"), ["a2", "a3", "a1"]);
});

test("clicked-first when it's already the first in its pool", () => {
  assert.deepEqual(channelPlaylist(pools, "b1"), ["b1", "b2"]);
});

test("stays within the same channel (no cross-channel bleed)", () => {
  assert.deepEqual(channelPlaylist(pools, "a3"), ["a3", "a1", "a2"]);
});

test("unknown video falls back to itself only", () => {
  assert.deepEqual(channelPlaylist(pools, "zzz"), ["zzz"]);
});

test("tolerates null entries within a matched channel pool", () => {
  const dirty = [[{ id: "a1" }, null, { id: "a3" }]];
  assert.deepEqual(channelPlaylist(dirty, "a3"), ["a3", "a1"]);
});

test("handles empty/malformed pools", () => {
  assert.deepEqual(channelPlaylist([], "x"), ["x"]);
  assert.deepEqual(channelPlaylist(null, "x"), ["x"]);
});
