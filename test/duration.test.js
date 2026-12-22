import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDuration } from "../js/duration.js";

test("formats minutes:seconds with zero-padded seconds", () => {
  assert.equal(formatDuration(75), "1:15");
  assert.equal(formatDuration(5), "0:05");
  assert.equal(formatDuration(600), "10:00");
});

test("formats hours when an hour or more", () => {
  assert.equal(formatDuration(3661), "1:01:01");
  assert.equal(formatDuration(7325), "2:02:05");
});

test("returns empty string for missing/zero/invalid", () => {
  assert.equal(formatDuration(0), "");
  assert.equal(formatDuration(-5), "");
  assert.equal(formatDuration(undefined), "");
  assert.equal(formatDuration(null), "");
  assert.equal(formatDuration("abc"), "");
});
