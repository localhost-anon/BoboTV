import { test } from "node:test";
import assert from "node:assert/strict";
import { browsableChannels, channelVideos } from "../js/browse.js";

const POOLS = [
  [
    { id: "a1", title: "old", thumbnail: "t-a1", channelId: "UC1", channelName: "Alpha", publishedAt: "2026-01-01T00:00:00Z" },
    { id: "a2", title: "new", thumbnail: "t-a2", channelId: "UC1", channelName: "Alpha", publishedAt: "2026-06-01T00:00:00Z" }
  ],
  [
    { id: "b1", title: "beta", thumbnail: "t-b1", channelId: "UC2", channelName: "Beta", publishedAt: "2026-03-01T00:00:00Z" }
  ]
];

test("browsableChannels lists non-hidden channels, newest thumbnail, count, order", () => {
  assert.deepEqual(browsableChannels(POOLS, []), [
    { channelId: "UC1", channelName: "Alpha", thumbnail: "t-a2", count: 2 },
    { channelId: "UC2", channelName: "Beta", thumbnail: "t-b1", count: 1 }
  ]);
});

test("browsableChannels excludes hidden channels and empty pools", () => {
  assert.deepEqual(browsableChannels(POOLS.concat([[]]), ["UC1"]), [
    { channelId: "UC2", channelName: "Beta", thumbnail: "t-b1", count: 1 }
  ]);
});

test("channelVideos returns one channel newest-first, blocked filtered", () => {
  const got = channelVideos(POOLS, "UC1", [{ id: "a9" }]);
  assert.deepEqual(got.map((v) => v.id), ["a2", "a1"]);
});

test("channelVideos filters a blocked id", () => {
  const got = channelVideos(POOLS, "UC1", [{ id: "a2" }]);
  assert.deepEqual(got.map((v) => v.id), ["a1"]);
});

test("channelVideos sorts missing publishedAt last, stable", () => {
  const pools = [[
    { id: "x1", channelId: "UC9", channelName: "Z" },
    { id: "x2", channelId: "UC9", channelName: "Z", publishedAt: "2026-05-01T00:00:00Z" },
    { id: "x3", channelId: "UC9", channelName: "Z" }
  ]];
  assert.deepEqual(channelVideos(pools, "UC9", []).map((v) => v.id), ["x2", "x1", "x3"]);
});

test("channelVideos returns [] for unknown channel", () => {
  assert.deepEqual(channelVideos(POOLS, "NOPE", []), []);
});

test("the picker never uses a blocked cover or counts an empty channel", () => {
  const cards = browsableChannels(POOLS, [], [{id:"a2"}, {id:"b1"}]);
  assert.deepEqual(cards, [{channelId:"UC1",channelName:"Alpha",thumbnail:"t-a1",count:1}]);
});
