import { test } from "node:test";
import assert from "node:assert/strict";
import { nextUpItem } from "../js/upnext.js";

const V = [
  { id: "a", title: "A", thumbnail: "ta" },
  { id: "b", title: "B", thumbnail: "tb" },
  { id: "c", title: "C", thumbnail: "tc" }
];

test("returns the next item for a middle id", () => {
  assert.deepEqual(nextUpItem(V, "a"), { id: "b", title: "B", thumbnail: "tb" });
});

test("wraps after the last id to the first", () => {
  assert.deepEqual(nextUpItem(V, "c"), { id: "a", title: "A", thumbnail: "ta" });
});

test("returns null for a single-item list", () => {
  assert.equal(nextUpItem([{ id: "a" }], "a"), null);
});

test("returns null for an empty list", () => {
  assert.equal(nextUpItem([], "a"), null);
});

test("returns null for an unknown current id", () => {
  assert.equal(nextUpItem(V, "zzz"), null);
});
