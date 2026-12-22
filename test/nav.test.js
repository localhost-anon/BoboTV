import { test } from "node:test";
import assert from "node:assert/strict";
import { nextFocusIndex } from "../js/nav.js";

test("ArrowRight moves one tile forward", () => {
  assert.equal(nextFocusIndex(0, "ArrowRight", 8, 4), 1);
});
test("ArrowDown moves one row down", () => {
  assert.equal(nextFocusIndex(0, "ArrowDown", 8, 4), 4);
});
test("ArrowLeft clamps at row start", () => {
  assert.equal(nextFocusIndex(0, "ArrowLeft", 8, 4), 0);
});
test("ArrowDown clamps at last row", () => {
  assert.equal(nextFocusIndex(6, "ArrowDown", 8, 4), 6);
});
test("ArrowDown reaches the last video when the final row is incomplete", () => {
  assert.equal(nextFocusIndex(31, "ArrowDown", 33, 4), 32);
  assert.equal(nextFocusIndex(32, "ArrowDown", 33, 4), 32);
});
