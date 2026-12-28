import { test } from "node:test";
import assert from "node:assert/strict";
import { isRefusal, refusalStep, loadRefused, markRefused, REFUSED_KEY, REFUSED_MS } from "../js/refused.js";

function memStorage() {
  const data = {};
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); }
  };
}

test("YouTube errors 100, 101 and 150 are refusals", () => {
  assert.equal(isRefusal("yt_100"), true);
  assert.equal(isRefusal("yt_101"), true);
  assert.equal(isRefusal("yt_150"), true);
});

test("other failures are not refusals", () => {
  ["yt_2", "yt_5", "timeout_start", "autoplay_blocked", "api_load", "unknown", "", undefined]
    .forEach((reason) => assert.equal(isRefusal(reason), false));
});

test("a refused start with a playlist opens the same video without a playlist", () => {
  ["yt_100", "yt_101", "yt_150"].forEach((reason) => {
    assert.equal(refusalStep(reason, true, 0), "solo");
    // The count of refused videos does not matter: the list can be the cause.
    assert.equal(refusalStep(reason, true, 2), "solo");
  });
});

test("the first and second refused videos in a row skip to the next video", () => {
  assert.equal(refusalStep("yt_150", false, 0), "skip");
  assert.equal(refusalStep("yt_150", false, 1), "skip");
});

test("the third refused video in a row shows the error panel", () => {
  assert.equal(refusalStep("yt_150", false, 2), "panel");
  assert.equal(refusalStep("yt_100", false, 5), "panel");
});

test("a failure that is not a refusal shows the error panel", () => {
  assert.equal(refusalStep("timeout_start", true, 0), "panel");
  assert.equal(refusalStep("yt_5", false, 0), "panel");
});

test("a refused video is hidden for 24 hours and shows again after that", () => {
  const storage = memStorage();
  const t0 = 1000000;
  markRefused(storage, "vid1", t0);
  assert.deepEqual(loadRefused(storage, t0), ["vid1"]);
  assert.deepEqual(loadRefused(storage, t0 + REFUSED_MS - 1), ["vid1"]);
  assert.deepEqual(loadRefused(storage, t0 + REFUSED_MS), []);
});

test("marking a video removes expired entries and keeps live ones", () => {
  const storage = memStorage();
  markRefused(storage, "old", 0);
  markRefused(storage, "live", REFUSED_MS - 10);
  markRefused(storage, "new", REFUSED_MS + 5);
  assert.deepEqual(Object.keys(JSON.parse(storage.getItem(REFUSED_KEY))).sort(), ["live", "new"]);
});

test("damaged storage reads as nothing hidden", () => {
  const storage = memStorage();
  storage.setItem(REFUSED_KEY, "{not json");
  assert.deepEqual(loadRefused(storage, 1), []);
  storage.setItem(REFUSED_KEY, "[1,2]");
  assert.deepEqual(loadRefused(storage, 1), []);
  markRefused(storage, "a", 1);
  assert.deepEqual(loadRefused(storage, 2), ["a"]);
});

test("an empty id is ignored", () => {
  const storage = memStorage();
  markRefused(storage, "", 1);
  assert.equal(storage.getItem(REFUSED_KEY), null);
});
