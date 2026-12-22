import { test } from "node:test";
import assert from "node:assert/strict";
import { makeChallenge, checkAnswer } from "../js/gate.js";

test("makeChallenge operands are integers 2..9", () => {
  // randFn=0 -> low end, ~1 -> high end
  assert.deepEqual(makeChallenge(() => 0), { a: 2, b: 2 });
  assert.deepEqual(makeChallenge(() => 0.999), { a: 9, b: 9 });
});

test("checkAnswer compares against the product (string or number)", () => {
  const c = { a: 7, b: 8 };
  assert.equal(checkAnswer(c, 56), true);
  assert.equal(checkAnswer(c, "56"), true);
  assert.equal(checkAnswer(c, 55), false);
  assert.equal(checkAnswer(c, ""), false);
});
