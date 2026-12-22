import { test } from "node:test";
import assert from "node:assert/strict";
import { uploadsPlaylistId, interleaveChannels } from "../js/api-core.js";

test("uploadsPlaylistId swaps UC prefix for UU", () => {
  assert.equal(uploadsPlaylistId("UCXkNod_JcH7PleOjwK_8rYQ"), "UUXkNod_JcH7PleOjwK_8rYQ");
});

test("uploadsPlaylistId throws on non-UC id", () => {
  assert.throws(() => uploadsPlaylistId("PL123"));
});

const v = (id, ch) => ({ id: id, title: id, thumbnail: "", publishedAt: "", channelName: ch });

test("interleaveChannels round-robins with shuffled channel order (deterministic randFn)", () => {
  const A = [v("a1", "A"), v("a2", "A")];
  const B = [v("b1", "B")];
  const C = [v("c1", "C"), v("c2", "C")];
  // randFn=()=>0 shuffles [A,B,C] -> [B,C,A]; round-robin -> b1,c1,a1,c2,a2
  const out = interleaveChannels([A, B, C], () => 0);
  assert.deepEqual(out.map((x) => x.id), ["b1", "c1", "a1", "c2", "a2"]);
});

test("interleaveChannels includes every video exactly once", () => {
  const A = [v("a1", "A"), v("a2", "A")];
  const B = [v("b1", "B")];
  const C = [v("c1", "C"), v("c2", "C")];
  const out = interleaveChannels([A, B, C], () => 0);
  assert.equal(out.length, 5);
  assert.deepEqual(out.map((x) => x.id).sort(), ["a1", "a2", "b1", "c1", "c2"]);
});

test("interleaveChannels never places two adjacent videos from the same channel", () => {
  const A = [v("a1", "A"), v("a2", "A"), v("a3", "A")];
  const B = [v("b1", "B"), v("b2", "B"), v("b3", "B")];
  const C = [v("c1", "C"), v("c2", "C"), v("c3", "C")];
  const out = interleaveChannels([A, B, C], () => 0);
  for (let i = 1; i < out.length; i++) {
    assert.notEqual(out[i].channelName, out[i - 1].channelName);
  }
});

test("interleaveChannels with one channel returns it unchanged (newest-first)", () => {
  const A = [v("a1", "A"), v("a2", "A"), v("a3", "A")];
  assert.deepEqual(interleaveChannels([A], () => 0).map((x) => x.id), ["a1", "a2", "a3"]);
});

test("interleaveChannels skips empty channel lists", () => {
  const out = interleaveChannels([[], [v("y1", "Y")]], () => 0);
  assert.deepEqual(out.map((x) => x.id), ["y1"]);
});
