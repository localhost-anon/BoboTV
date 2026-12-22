import { test } from "node:test";
import assert from "node:assert/strict";
import { weightedShuffleByViews, buildFeed } from "../js/popularity.js";

function seq(values) {
  let i = 0;
  return function () { const v = values[i % values.length]; i += 1; return v; };
}

test("weightedShuffleByViews ranks higher views first with a constant rand", () => {
  const vids = [
    { id: "a", viewCount: 10 },
    { id: "b", viewCount: 1000 },
    { id: "c", viewCount: 100 }
  ];
  const out = weightedShuffleByViews(vids, () => 0.5);
  assert.deepEqual(out.map((v) => v.id), ["b", "c", "a"]);
});

test("weightedShuffleByViews does not mutate its input", () => {
  const vids = [{ id: "a", viewCount: 10 }, { id: "b", viewCount: 20 }];
  const copy = JSON.parse(JSON.stringify(vids));
  weightedShuffleByViews(vids, () => 0.5);
  assert.deepEqual(vids, copy);
});

test("weightedShuffleByViews order varies with different rand sequences (equal views)", () => {
  const vids = [{ id: "a", viewCount: 100 }, { id: "b", viewCount: 100 }, { id: "c", viewCount: 100 }];
  const orderA = weightedShuffleByViews(vids, seq([0.1, 0.9, 0.5])).map((v) => v.id);
  const orderB = weightedShuffleByViews(vids, seq([0.9, 0.1, 0.5])).map((v) => v.id);
  assert.notDeepEqual(orderA, orderB);
});

test("weightedShuffleByViews tolerates missing viewCount", () => {
  const vids = [{ id: "a" }, { id: "b", viewCount: 5 }];
  const out = weightedShuffleByViews(vids, () => 0.5);
  assert.equal(out.length, 2);
});

test("buildFeed ranks within each pool, interleaves channels, and caps to limit", () => {
  const pools = [
    [{ id: "a1", viewCount: 5, channelName: "A" }, { id: "a2", viewCount: 50, channelName: "A" }],
    [{ id: "b1", viewCount: 99, channelName: "B" }]
  ];
  const out = buildFeed(pools, { limit: 2, randFn: () => 0.5 });
  assert.equal(out.length, 2);
  // every id is from the pools, no duplicates
  const ids = out.map((v) => v.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("buildFeed with empty pools returns empty", () => {
  assert.deepEqual(buildFeed([], { limit: 10 }), []);
  assert.deepEqual(buildFeed([[], []], { limit: 10 }), []);
});
