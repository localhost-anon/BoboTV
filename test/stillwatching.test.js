// test/stillwatching.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { createStillWatching } from "../js/stillwatching.js";

test("prompts after N advances, exactly once", () => {
  let prompts = 0;
  const sw = createStillWatching({ n: 3, onPrompt: function () { prompts++; } });
  sw.onAdvance(); sw.onAdvance();
  assert.equal(prompts, 0);
  sw.onAdvance(); // 3rd -> prompt
  assert.equal(prompts, 1);
  sw.onAdvance(); // still latched, no second prompt
  assert.equal(prompts, 1);
});

test("manual pick resets the counter", () => {
  let prompts = 0;
  const sw = createStillWatching({ n: 3, onPrompt: function () { prompts++; } });
  sw.onAdvance(); sw.onAdvance();
  sw.onManualPick();
  assert.equal(sw.count(), 0);
  sw.onAdvance(); sw.onAdvance();
  assert.equal(prompts, 0);
  sw.onAdvance();
  assert.equal(prompts, 1);
});

test("reset clears the latch so it can prompt again", () => {
  let prompts = 0;
  const sw = createStillWatching({ n: 2, onPrompt: function () { prompts++; } });
  sw.onAdvance(); sw.onAdvance();
  assert.equal(prompts, 1);
  sw.reset();
  sw.onAdvance(); sw.onAdvance();
  assert.equal(prompts, 2);
});
