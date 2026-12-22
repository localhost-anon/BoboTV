import { test } from "node:test";
import assert from "node:assert/strict";
import { filterSuggestions } from "../js/suggest.js";

const S = [
  { id: "UCa", name: "A", thumbnail: "", handle: "a" },
  { id: "UCb", name: "B", thumbnail: "", handle: "b" },
  { id: "UCc", name: "C", thumbnail: "", handle: "c" }
];

test("excludes ids already present, preserves order", () => {
  assert.deepEqual(filterSuggestions(S, ["UCb"]).map((s) => s.id), ["UCa", "UCc"]);
});

test("empty exclude list returns all", () => {
  assert.deepEqual(filterSuggestions(S, []).map((s) => s.id), ["UCa", "UCb", "UCc"]);
});

test("all excluded returns empty", () => {
  assert.deepEqual(filterSuggestions(S, ["UCa", "UCb", "UCc"]), []);
});

test("dedupes suggestions by id", () => {
  const dup = [{ id: "UCa", name: "A", thumbnail: "", handle: "a" }, { id: "UCa", name: "A2", thumbnail: "", handle: "a2" }];
  assert.deepEqual(filterSuggestions(dup, []).map((s) => s.id), ["UCa"]);
});

test("handles missing/empty inputs", () => {
  assert.deepEqual(filterSuggestions(null, ["UCa"]), []);
  assert.deepEqual(filterSuggestions(S, null).map((s) => s.id), ["UCa", "UCb", "UCc"]);
});
