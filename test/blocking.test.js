import { test } from "node:test";
import assert from "node:assert/strict";
import { filterFeedPools, findBlockedVideo, videoAllowed } from "../js/blocking.js";

test("filterFeedPools removes only matching ids and drops empty pools", () => {
  const pools = [
    { channelId: "UC1", channelName: "A", videos: [{ id: "v1", title: "one" }, { id: "v2", title: "two" }] },
    { channelId: "UC2", channelName: "B", videos: [{ id: "v3", title: "three" }] }
  ];
  const blocked = [
    { id: "v2", title: "two", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T00:00:00Z" }
  ];
  assert.deepEqual(filterFeedPools(pools, blocked), [
    { channelId: "UC1", channelName: "A", videos: [{ id: "v1", title: "one" }] },
    { channelId: "UC2", channelName: "B", videos: [{ id: "v3", title: "three" }] }
  ]);
});

test("findBlockedVideo returns metadata by id", () => {
  const blocked = [
    { id: "v1", title: "one", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T00:00:00Z" }
  ];
  assert.deepEqual(findBlockedVideo(blocked, "v1"), blocked[0]);
  assert.equal(findBlockedVideo(blocked, "v2"), null);
});

test("saved videos require an approved channel and an unblocked id", () => {
  const allowed = videoAllowed([{id:"A"}], ["old", {id:"new"}]);
  for (const video of [null, {}, {channelId:"A"}, {id:"x"}, {id:"x",channelId:"B"},
    {id:"old",channelId:"A"}, {id:"new",channelId:"A"}]) assert.equal(allowed(video), false);
  assert.equal(allowed({id:"x",channelId:"A"}), true);
});

test("videoAllowed rejects a video the crawl removed for its language", () => {
  const channels = [{ id: "UC1" }];
  const saved = { id: "ru1", channelId: "UC1" };
  assert.equal(videoAllowed(channels, [])(saved), true);
  assert.equal(videoAllowed(channels, [], ["ru1"])(saved), false);
  assert.equal(videoAllowed(channels, [], ["ru1"])({ id: "en1", channelId: "UC1" }), true);
});
