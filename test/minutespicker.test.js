// test/minutespicker.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { stepBudget, clampMinutes, sliderPct, sliderMinutes } from "../js/minutespicker.js";

test("stepBudget moves by 15 minutes per click", () => {
  assert.equal(stepBudget(180, 1), 195);
  assert.equal(stepBudget(180, -1), 165);
});

test("stepBudget snaps off-grid values toward the arrow direction", () => {
  assert.equal(stepBudget(170, 1), 180);
  assert.equal(stepBudget(170, -1), 165);
});

test("stepBudget clamps at the lower bound (15) without wrapping", () => {
  assert.equal(stepBudget(15, -1), 15);
});

test("stepBudget clamps at the upper bound (1440) without wrapping", () => {
  assert.equal(stepBudget(1440, 1), 1440);
});

test("clampMinutes keeps valid values and falls back on invalid", () => {
  assert.equal(clampMinutes("90"), 90);
  assert.equal(clampMinutes("9999"), 1440);
  assert.equal(clampMinutes(""), 180);
  assert.equal(clampMinutes("0"), 180);
});

test("the pointer slider reaches every remote step, including values above three hours", () => {
  for (let value = 15; value <= 1440; value += 15) {
    assert.equal(sliderMinutes(sliderPct(value) / 100), value);
  }
  assert.equal(sliderMinutes(-1), 15);
  assert.equal(sliderMinutes(2), 1440);
});
