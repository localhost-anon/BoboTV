import { test } from "node:test";
import assert from "node:assert/strict";
import { loadAdded, loadHidden, addChannel, hideChannel, unhide, effectiveChannels, readState, writeState, isEmptyState, loadConfig, saveConfig, loadBlockedVideos, blockVideo, unblockVideo, loadLanguageBlocked, saveLanguageBlocked } from "../js/store.js";

function fakeStorage(initial) {
  const data = Object.assign({}, initial);
  return { data, getItem(k) { return k in data ? data[k] : null; }, setItem(k, v) { data[k] = v; } };
}

test("loadAdded returns [] when missing or malformed", () => {
  assert.deepEqual(loadAdded(fakeStorage({})), []);
  assert.deepEqual(loadAdded(fakeStorage({ "bobotv.added": "not json" })), []);
});

test("addChannel appends and dedupes by id", () => {
  const s = fakeStorage({});
  addChannel(s, { id: "UC1", name: "One" });
  addChannel(s, { id: "UC1", name: "One again" });
  assert.deepEqual(loadAdded(s), [{ id: "UC1", name: "One" }]);
});

test("hideChannel / unhide manage the hidden list", () => {
  const s = fakeStorage({});
  hideChannel(s, "UCx");
  assert.deepEqual(loadHidden(s), ["UCx"]);
  hideChannel(s, "UCx");
  assert.deepEqual(loadHidden(s), ["UCx"]);
  unhide(s, "UCx");
  assert.deepEqual(loadHidden(s), []);
});

test("effectiveChannels merges baked+added, drops hidden, dedupes, baked first", () => {
  const baked = [{ id: "UCa", name: "A" }, { id: "UCb", name: "B" }];
  const s = fakeStorage({
    "bobotv.added": JSON.stringify([{ id: "UCc", name: "C" }, { id: "UCa", name: "dup" }]),
    "bobotv.hidden": JSON.stringify(["UCb"])
  });
  assert.deepEqual(effectiveChannels(baked, s), [{ id: "UCa", name: "A" }, { id: "UCc", name: "C" }]);
});

test("re-adding a removed channel unhides it and makes it visible", () => {
  const s = fakeStorage({
    "bobotv.hidden": JSON.stringify(["UCx"])
  });
  addChannel(s, { id: "UCx", name: "X" });
  assert(!loadHidden(s).includes("UCx"));
  assert.deepEqual(effectiveChannels([], s), [{ id: "UCx", name: "X" }]);
});

test("readState reflects stored added/hidden", () => {
  const s = fakeStorage({
    "bobotv.added": JSON.stringify([{ id: "UC1", name: "A" }]),
    "bobotv.hidden": JSON.stringify(["UCx"])
  });
  assert.deepEqual(readState(s), { added: [{ id: "UC1", name: "A" }], hidden: ["UCx"], blockedVideos: [], limits: null });
});

test("writeState persists both lists; tolerates missing fields", () => {
  const s = fakeStorage({});
  writeState(s, { added: [{ id: "UC2", name: "B" }], hidden: ["UCy"] });
  assert.deepEqual(readState(s), { added: [{ id: "UC2", name: "B" }], hidden: ["UCy"], blockedVideos: [], limits: null });
  writeState(s, {});
  assert.deepEqual(readState(s), { added: [], hidden: [], blockedVideos: [], limits: null });
});

test("isEmptyState true only when both empty/absent", () => {
  assert.equal(isEmptyState({ added: [], hidden: [] }), true);
  assert.equal(isEmptyState({ added: [{ id: "UC1", name: "A" }], hidden: [] }), false);
  assert.equal(isEmptyState({ added: [], hidden: ["UCx"] }), false);
  assert.equal(isEmptyState(null), true);
});

test("loadConfig returns null when unset, round-trips saveConfig", () => {
  const s = fakeStorage({});
  assert.equal(loadConfig(s), null);
  const cfg = { budgetMin: 60, bedtime: "21:00", overrideMin: 10 };
  saveConfig(s, cfg);
  assert.deepEqual(loadConfig(s), cfg);
});

test("writeState with limits persists config; readState carries limits back", () => {
  const s = fakeStorage({});
  const limits = { budgetMin: 90, bedtime: "20:30", overrideMin: 5 };
  writeState(s, { added: [{ id: "UC1", name: "A" }], hidden: [], limits: limits });
  const st = readState(s);
  assert.deepEqual(st.limits, limits);
  assert.equal(st.added.length, 1);
});

test("loadBlockedVideos returns [] when missing or malformed", () => {
  assert.deepEqual(loadBlockedVideos(fakeStorage({})), []);
  assert.deepEqual(loadBlockedVideos(fakeStorage({ "bobotv.blockedVideos": "not json" })), []);
});

test("blockVideo appends and dedupes by id", () => {
  const s = fakeStorage({});
  blockVideo(s, { id: "v1", title: "one", thumbnail: "thumb-1", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T00:00:00Z" });
  blockVideo(s, { id: "v1", title: "one again", thumbnail: "thumb-2", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T01:00:00Z" });
  assert.deepEqual(loadBlockedVideos(s), [
    { id: "v1", title: "one", thumbnail: "thumb-1", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T00:00:00Z" }
  ]);
});

test("writeState carries the durable blockedVideos shape and isEmptyState treats it as non-empty", () => {
  const s = fakeStorage({});
  writeState(s, {
    added: [],
    hidden: [],
    blockedVideos: [{ id: "v1", title: "one", thumbnail: "thumb-1", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T00:00:00Z" }],
    limits: null
  });
  assert.deepEqual(readState(s).blockedVideos, [
    { id: "v1", title: "one", thumbnail: "thumb-1", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T00:00:00Z" }
  ]);
  assert.equal(isEmptyState(readState(s)), false);
});

test("unblockVideo removes the blocked item by id", () => {
  const s = fakeStorage({});
  blockVideo(s, { id: "v1", title: "one", thumbnail: "thumb-1", channelId: "UC1", channelName: "A" });
  unblockVideo(s, "v1");
  assert.deepEqual(loadBlockedVideos(s), []);
});

test("a household with only limits still has remote data", () => {
  assert.equal(isEmptyState({ limits: { bedtimeEnabled: false } }), false);
});

test("language-blocked ids are stored and read back; bad data reads as []", () => {
  const data = {};
  const s = { getItem: function (k) { return k in data ? data[k] : null; }, setItem: function (k, v) { data[k] = String(v); } };
  assert.deepEqual(loadLanguageBlocked(s), []);
  saveLanguageBlocked(s, ["ru1", "it2"]);
  assert.deepEqual(loadLanguageBlocked(s), ["ru1", "it2"]);
  saveLanguageBlocked(s, "nope");
  assert.deepEqual(loadLanguageBlocked(s), ["ru1", "it2"]);
  data["bobotv.languageBlocked"] = "not json";
  assert.deepEqual(loadLanguageBlocked(s), []);
  data["bobotv.languageBlocked"] = JSON.stringify(["ok", 5, null, ""]);
  assert.deepEqual(loadLanguageBlocked(s), ["ok"]);
  saveLanguageBlocked({ setItem: function () { throw new Error("full"); } }, ["x"]);
});

test("atChannelLimit is true at 50 visible channels; hidden channels free a slot", async () => {
  const { atChannelLimit, MAX_CHANNELS, CHANNEL_LIMIT_TEXT } = await import("../js/store.js");
  const items = new Map();
  const st = { getItem: (k) => (items.has(k) ? items.get(k) : null), setItem: (k, v) => items.set(k, String(v)), removeItem: (k) => items.delete(k) };
  assert.equal(MAX_CHANNELS, 50);
  for (let i = 1; i <= 49; i++) addChannel(st, { id: "UC" + String(i).padStart(22, "0"), name: "c" + i });
  assert.equal(atChannelLimit([], st), false);
  addChannel(st, { id: "UC" + String(50).padStart(22, "0"), name: "c50" });
  assert.equal(atChannelLimit([], st), true);
  hideChannel(st, "UC" + String(1).padStart(22, "0"));
  assert.equal(atChannelLimit([], st), false);
  assert.equal(CHANNEL_LIMIT_TEXT, "You can add up to 50 channels. Remove one first.");
});
