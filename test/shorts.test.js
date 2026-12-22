// test/shorts.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { isShort, filterShorts } from "../js/shorts.js";

const v = (over) => Object.assign({ id: "x", title: "A video", durationSeconds: 600 }, over);

test("isShort flags short durations (<=60s)", () => {
  assert.equal(isShort(v({ durationSeconds: 30 })), true);
  assert.equal(isShort(v({ durationSeconds: 60 })), true);
  assert.equal(isShort(v({ durationSeconds: 61 })), false);
  assert.equal(isShort(v({ durationSeconds: 600 })), false);
});

test("isShort flags #shorts in the title regardless of duration", () => {
  assert.equal(isShort(v({ title: "Fun time #Shorts", durationSeconds: 600 })), true);
  assert.equal(isShort(v({ title: "Tallest Sunflower 🌻 #shorts #summer", durationSeconds: 240 })), true);
});

test("isShort does NOT flag live / unknown duration (0)", () => {
  assert.equal(isShort(v({ durationSeconds: 0 })), false);
  assert.equal(isShort(v({ durationSeconds: undefined })), false);
});

test("isShort respects a custom max", () => {
  assert.equal(isShort(v({ durationSeconds: 120 }), 180), true);
  assert.equal(isShort(v({ durationSeconds: 200 }), 180), false);
});

test("filterShorts removes shorts, keeps full videos", () => {
  const list = [
    v({ id: "a", durationSeconds: 30 }),               // short (dur)
    v({ id: "b", durationSeconds: 600 }),              // keep
    v({ id: "c", title: "x #Shorts", durationSeconds: 500 }), // short (tag)
    v({ id: "d", durationSeconds: 0 })                 // keep (live)
  ];
  assert.deepEqual(filterShorts(list).map((x) => x.id), ["b", "d"]);
});

test("filterShorts tolerates empty / missing", () => {
  assert.deepEqual(filterShorts([]), []);
  assert.deepEqual(filterShorts(null), []);
});
