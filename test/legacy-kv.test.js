import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const kv = require("../api/_kv.cjs");
const channels = require("../api/channels.js");

// A fake Upstash REST endpoint backed by a Map.
function fakeUpstash(initial) {
  const store = new Map(Object.entries(initial || {}));
  const calls = [];
  const fetchFn = async (url, opts) => {
    const path = decodeURIComponent(new URL(url).pathname);
    calls.push((opts && opts.method || "GET") + " " + path);
    const [, op, key] = path.match(/^\/(get|set)\/(.*)$/) || [];
    if (op === "get") return { ok: true, json: async () => ({ result: store.has(key) ? store.get(key) : null }) };
    if (op === "set") { store.set(key, opts.body); return { ok: true, json: async () => ({ result: "OK" }) }; }
    return { ok: false, status: 404 };
  };
  return { store, calls, fetchFn };
}

async function withEnv(env, fetchFn, fn) {
  const saved = { ...process.env };
  const savedFetch = globalThis.fetch;
  Object.assign(process.env, { KV_REST_API_URL: "https://kv.test", KV_REST_API_TOKEN: "t" }, env);
  for (const k of Object.keys(env)) if (env[k] === undefined) delete process.env[k];
  globalThis.fetch = fetchFn;
  try { return await fn(); } finally {
    process.env = saved;
    globalThis.fetch = savedFetch;
  }
}

function fakeRes() {
  return {
    code: 0, body: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; }
  };
}

test("legacyKey maps bobotv: keys to the configured prefix only", async () => {
  await withEnv({ LEGACY_KEY_PREFIX: "old" }, globalThis.fetch, async () => {
    assert.equal(kv.legacyKey("bobotv:videos:UC1"), "old:videos:UC1");
    assert.equal(kv.legacyKey("other:x"), "");
  });
  await withEnv({ LEGACY_KEY_PREFIX: undefined }, globalThis.fetch, async () => {
    assert.equal(kv.legacyKey("bobotv:videos:UC1"), "");
  });
});

test("kvGet copies a missing key forward from the legacy prefix once", async () => {
  const up = fakeUpstash({ "old:videos:UC1": "{\"v\":1}" });
  await withEnv({ LEGACY_KEY_PREFIX: "old:" }, up.fetchFn, async () => {
    assert.equal(await kv.kvGet("bobotv:videos:UC1"), "{\"v\":1}");
    assert.equal(up.store.get("bobotv:videos:UC1"), "{\"v\":1}");
    assert.equal(up.store.get("old:videos:UC1"), "{\"v\":1}", "the old key stays");
    up.calls.length = 0;
    await kv.kvGet("bobotv:videos:UC1");
    assert.deepEqual(up.calls, ["GET /get/bobotv:videos:UC1"], "second read uses the new key only");
  });
});

test("kvGet never overwrites an existing key and ignores legacy data without config", async () => {
  const up = fakeUpstash({ "bobotv:channels": "new", "old:channels": "old" });
  await withEnv({ LEGACY_KEY_PREFIX: "old" }, up.fetchFn, async () => {
    assert.equal(await kv.kvGet("bobotv:channels"), "new");
  });
  const up2 = fakeUpstash({ "old:channels": "old" });
  await withEnv({ LEGACY_KEY_PREFIX: undefined }, up2.fetchFn, async () => {
    assert.equal(await kv.kvGet("bobotv:channels"), null);
    assert.equal(up2.store.has("bobotv:channels"), false);
  });
});

test("the retired /api/channels answers 410 for every method", async () => {
  for (const method of ["GET", "POST"]) {
    const res = fakeRes();
    await channels({ method, headers: { "x-bobotv-token": "anything" }, body: { added: [] } }, res);
    assert.equal(res.code, 410);
  }
});

test("KV_ENV_PREFIX selects prefixed KV settings for every KV helper", async () => {
  const seen = [];
  const fetchFn = async (url, opts) => {
    seen.push(new URL(url).host + " " + opts.headers.Authorization);
    return { ok: true, json: async () => ({ result: null }) };
  };
  const env = {
    KV_REST_API_URL: undefined, KV_REST_API_TOKEN: undefined,
    KV_ENV_PREFIX: "myapp_", myapp_KV_REST_API_URL: "https://pref.test", myapp_KV_REST_API_TOKEN: "pt"
  };
  await withEnv(env, fetchFn, async () => {
    await kv.kvGet("bobotv:x");
    await kv.store.smembers("bobotv:subscribed");
  });
  assert.deepEqual(seen, ["pref.test Bearer pt", "pref.test Bearer pt"]);
});

test("without KV_ENV_PREFIX the plain KV settings are used", async () => {
  const seen = [];
  const fetchFn = async (url, opts) => {
    seen.push(new URL(url).host + " " + opts.headers.Authorization);
    return { ok: true, json: async () => ({ result: null }) };
  };
  await withEnv({ KV_ENV_PREFIX: undefined }, fetchFn, async () => { await kv.kvGet("bobotv:x"); });
  assert.deepEqual(seen, ["kv.test Bearer t"]);
});
