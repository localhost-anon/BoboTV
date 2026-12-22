import { test } from "node:test";
import assert from "node:assert/strict";
import channels from "../api/channels.js";

test("cleanState preserves valid blocked videos and strips invalid rows", () => {
  const out = channels.cleanState({
    added: [],
    hidden: [],
    blockedVideos: [
      { id: "v1", title: "one", thumbnail: "t1", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T00:00:00Z" },
      { id: "v2", title: "two", channelId: "UC2", channelName: "B", blockedAt: "2026-06-21T00:00:01Z" },
      { title: "bad row" },
      { id: "v1", title: "dup", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T00:00:00Z" }
    ],
    limits: null
  });
  assert.deepEqual(out.blockedVideos, [
    { id: "v1", title: "one", thumbnail: "t1", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T00:00:00Z" },
    { id: "v2", title: "two", thumbnail: "", channelId: "UC2", channelName: "B", blockedAt: "2026-06-21T00:00:01Z" }
  ]);
});

test("the household round-trip preserves false and defaults old limits to enabled", () => {
  for (const enabled of [false, true, undefined]) {
    const state = { added: [], hidden: [], limits: { budgetMin: 45, bedtime: "18:30", overrideMin: 10, bedtimeEnabled: enabled } };
    const saved = channels.cleanState(state);
    assert.deepEqual(channels.cleanState(JSON.parse(JSON.stringify(saved))).limits,
      { ...state.limits, bedtimeEnabled: enabled !== false });
  }
});
