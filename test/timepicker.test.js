// test/timepicker.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { stepHour, stepMinute, formatHHMM, parseHHMM } from "../js/timepicker.js";

test("stepHour increments and wraps 0..23", () => {
  assert.equal(stepHour(22, 1), 23);
  assert.equal(stepHour(23, 1), 0);
  assert.equal(stepHour(0, -1), 23);
});

test("stepMinute steps by 5 and wraps 0..55", () => {
  assert.equal(stepMinute(0, 1), 5);
  assert.equal(stepMinute(55, 1), 0);
  assert.equal(stepMinute(0, -1), 55);
});

test("stepMinute snaps non-multiples of 5 before stepping", () => {
  assert.equal(stepMinute(12, 1), 15);
  assert.equal(stepMinute(12, -1), 10);
});

test("formatHHMM zero-pads", () => {
  assert.equal(formatHHMM(9, 5), "09:05");
  assert.equal(formatHHMM(22, 0), "22:00");
});

test("parseHHMM parses valid strings", () => {
  assert.deepEqual(parseHHMM("22:00"), { h: 22, m: 0 });
  assert.deepEqual(parseHHMM("09:30"), { h: 9, m: 30 });
});

test("parseHHMM snaps minutes to a multiple of 5", () => {
  assert.deepEqual(parseHHMM("21:32"), { h: 21, m: 30 });
});

test("parseHHMM falls back to default bedtime on invalid input", () => {
  assert.deepEqual(parseHHMM("nope"), { h: 22, m: 0 });
  assert.deepEqual(parseHHMM("99:99"), { h: 22, m: 0 });
});
