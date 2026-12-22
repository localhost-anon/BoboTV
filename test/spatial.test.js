import { test } from "node:test";
import assert from "node:assert/strict";
import { nextByDirection } from "../js/spatial.js";

// 3x3 grid of 100x100 cells at 120px pitch; indices row-major 0..8.
const grid = [];
for (let row = 0; row < 3; row++)
  for (let col = 0; col < 3; col++)
    grid.push({ x: col * 120, y: row * 120, w: 100, h: 100 });

test("from center, each arrow picks the correct neighbor", () => {
  assert.equal(nextByDirection(grid, 4, "ArrowRight"), 5);
  assert.equal(nextByDirection(grid, 4, "ArrowLeft"), 3);
  assert.equal(nextByDirection(grid, 4, "ArrowUp"), 1);
  assert.equal(nextByDirection(grid, 4, "ArrowDown"), 7);
});

test("at an edge with no candidate, focus stays put", () => {
  assert.equal(nextByDirection(grid, 5, "ArrowRight"), 5); // rightmost middle
  assert.equal(nextByDirection(grid, 1, "ArrowUp"), 1);    // top row
});

test("nearest in direction wins, preferring same column", () => {
  // From idx4 (center), Down candidates are 6,7,8; same-column 7 should win.
  assert.equal(nextByDirection(grid, 4, "ArrowDown"), 7);
});

test("a wide control below a row is reached by Down", () => {
  // two buttons in a row, plus a wide one spanning beneath them
  const layout = [
    { x: 0, y: 0, w: 100, h: 40 },    // 0 top-left
    { x: 120, y: 0, w: 100, h: 40 },  // 1 top-right
    { x: 0, y: 80, w: 220, h: 40 }    // 2 wide below
  ];
  assert.equal(nextByDirection(layout, 0, "ArrowDown"), 2);
  assert.equal(nextByDirection(layout, 1, "ArrowDown"), 2);
});

test("invalid index returns it unchanged", () => {
  assert.equal(nextByDirection(grid, -1, "ArrowDown"), -1);
});

test("unknown key returns currentIndex unchanged", () => {
  assert.equal(nextByDirection(grid, 4, "Tab"), 4);
});

import { ringBox } from "../js/spatial.js";

test("ringBox pads the rect on every side", () => {
  const box = ringBox({ left: 100, top: 200, width: 400, height: 300 }, 12);
  assert.deepEqual(box, { x: 88, y: 188, w: 424, h: 324 });
});

test("ringBox rounds to whole pixels so the ring edge stays crisp", () => {
  const box = ringBox({ left: 10.4, top: 20.6, width: 99.5, height: 50.2 }, 3);
  assert.deepEqual(box, { x: 7, y: 18, w: 106, h: 56 });
});
