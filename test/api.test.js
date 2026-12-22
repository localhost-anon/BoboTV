import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchFeed } from "../js/api.js";

test("fetchFeed GETs /api/feed and returns the pools array", async () => {
  let url = "";
  const fetchFn = async (u) => { url = u; return { ok: true, json: async () => ({ pools: [
    { channelId: "UC1", channelName: "A", videos: [{ id: "v1", viewCount: 5 }] }
  ] }) }; };
  const out = await fetchFeed({ fetchFn });
  assert.match(url, /\/api\/feed$/);
  assert.equal(out.length, 1);                       // one pool
  assert.equal(out[0][0].id, "v1");                  // pool flattened to its videos array
  assert.equal(out[0][0].channelName, "A");           // pool channelName carried onto video
});

test("fetchFeed preserves channelId and channelName on every returned video", async () => {
  const fetchFn = async function () {
    return { ok: true, json: async function () { return { pools: [
      { channelId: "UC1", channelName: "A", videos: [{ id: "v1", viewCount: 5 }] }
    ] }; } };
  };
  const out = await fetchFeed({ fetchFn: fetchFn });
  assert.equal(out[0][0].channelId, "UC1");
  assert.equal(out[0][0].channelName, "A");
});

test("fetchFeed returns [] on a non-ok or thrown response", async () => {
  assert.deepEqual(await fetchFeed({ fetchFn: async () => ({ ok: false }) }), []);
  assert.deepEqual(await fetchFeed({ fetchFn: async () => { throw new Error("net"); } }), []);
});

test("fetchFeed throws on failure when throwOnError is set (lets the UI show an error state)", async () => {
  await assert.rejects(fetchFeed({ throwOnError: true, fetchFn: async () => ({ ok: false, status: 500 }) }));
  await assert.rejects(fetchFeed({ throwOnError: true, fetchFn: async () => { throw new Error("net"); } }));
  // valid-but-empty 200 still resolves to [] (empty != error)
  assert.deepEqual(await fetchFeed({ throwOnError: true, fetchFn: async () => ({ ok: true, json: async () => ({ pools: [] }) }) }), []);
});

test("a malformed pool cannot mix videos from unrelated channels", async () => {
  const data = { pools: [{ channelId:"A", videos:[null, {}, { id:"bad", channelId:"B" }, { id:"good" }] }] };
  const pools = await fetchFeed({ fetchFn: async () => ({ok:true, json:async () => data}) });
  assert.deepEqual(pools[0].map(v => v.id), ["good"]);
});

test("fetchFeed reports the language-blocked ids", async () => {
  let ids = null;
  const fetchFn = async () => ({ ok: true, json: async () => ({ pools: [], languageBlocked: ["ru1", "it2"] }) });
  await fetchFeed({ fetchFn, onLanguageBlocked: function (list) { ids = list; } });
  assert.deepEqual(ids, ["ru1", "it2"]);
  await fetchFeed({ fetchFn: async () => ({ ok: true, json: async () => ({ pools: [] }) }), onLanguageBlocked: function (list) { ids = list; } });
  assert.deepEqual(ids, []);
});
