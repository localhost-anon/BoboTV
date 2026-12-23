import { test } from "node:test";
import assert from "node:assert/strict";
import rl from "../api/_ratelimit.cjs";
import search from "../api/search.js";
import { createRequire } from "node:module";
const { memStore } = createRequire(import.meta.url)("./helpers/memstore.cjs");

// In-memory KV that counts commands, so the test can assert the budget.
function fakeKv() {
  const store = new Map(); const ttl = new Map(); let commands = 0;
  return {
    store, ttl, get commands() { return commands; },
    async kvIncr(k) { commands++; const v = (store.get(k) || 0) + 1; store.set(k, v); return v; },
    async kvExpire(k, s) { commands++; ttl.set(k, s); }
  };
}
const req = (ip, extra) => ({ method: "GET", headers: Object.assign(ip ? { "x-forwarded-for": ip } : {}, extra || {}), query: { q: "bluey" } });
const NOW = Date.UTC(2026, 11, 21, 12, 0, 0);

test("allows requests under both limits and uses at most 4 KV commands", async () => {
  const kv = fakeKv();
  const v = await rl.checkSearchLimit(req("1.2.3.4"), { kv, now: NOW });
  assert.deepEqual(v, { allowed: true });
  assert.equal(kv.commands, 4);              // 2× INCR + 2× first-hit EXPIRE
  const v2 = await rl.checkSearchLimit(req("1.2.3.4"), { kv, now: NOW + 1000 });
  assert.deepEqual(v2, { allowed: true });
  assert.equal(kv.commands, 6);              // later hits: 2× INCR only
});

test("the 21st request from one IP inside 10 minutes is refused with scope ip", async () => {
  const kv = fakeKv();
  for (let i = 0; i < 20; i++) assert.equal((await rl.checkSearchLimit(req("9.9.9.9"), { kv, now: NOW + i })).allowed, true);
  const v = await rl.checkSearchLimit(req("9.9.9.9"), { kv, now: NOW + 21 });
  assert.equal(v.allowed, false);
  assert.equal(v.scope, "ip");
  assert.ok(v.retryAfterSec >= 1 && v.retryAfterSec <= 600);
  // another IP is unaffected
  assert.equal((await rl.checkSearchLimit(req("8.8.8.8"), { kv, now: NOW })).allowed, true);
});

test("the per-IP window resets after 10 minutes", async () => {
  const kv = fakeKv();
  for (let i = 0; i < 21; i++) await rl.checkSearchLimit(req("9.9.9.9"), { kv, now: NOW });
  const v = await rl.checkSearchLimit(req("9.9.9.9"), { kv, now: NOW + rl.IP_WINDOW_MS });
  assert.equal(v.allowed, true);
});

test("the 61st search of a UTC day is refused globally even across IPs", async () => {
  const kv = fakeKv();
  for (let i = 0; i < 60; i++) assert.equal((await rl.checkSearchLimit(req("10.0.0." + i), { kv, now: NOW })).allowed, true);
  const v = await rl.checkSearchLimit(req("10.0.1.1"), { kv, now: NOW });
  assert.equal(v.allowed, false);
  assert.equal(v.scope, "global");
  assert.equal(v.retryAfterSec, 12 * 3600);  // NOW is 12:00 UTC → next midnight
  // next day is a fresh bucket
  assert.equal((await rl.checkSearchLimit(req("10.0.1.1"), { kv, now: NOW + 86400000 })).allowed, true);
});

test("keys are bobotv:rl:* with a TTL and hold a hashed IP, not the raw address", async () => {
  const kv = fakeKv();
  await rl.checkSearchLimit(req("203.0.113.7"), { kv, now: NOW });
  const keys = [...kv.store.keys()];
  assert.equal(keys.length, 2);
  for (const k of keys) {
    assert.ok(k.startsWith("bobotv:rl:"), k);
    assert.ok(!k.includes("203.0.113.7"), "raw IP must not appear in " + k);
    assert.ok(kv.ttl.get(k) > 0, "TTL set on " + k);
  }
  assert.ok(keys.some((k) => k.startsWith("bobotv:rl:ip:" + rl.hashIp("203.0.113.7") + ":")));
  assert.ok(keys.includes("bobotv:rl:global:2026-12-21"));
});

test("a missing x-forwarded-for falls into the shared unknown bucket", async () => {
  assert.equal(rl.clientIp({ headers: {} }), "unknown");
  assert.equal(rl.clientIp({ headers: { "x-forwarded-for": " 1.1.1.1, 2.2.2.2" } }), "1.1.1.1");
  assert.equal(rl.clientIp({ headers: { "x-real-ip": "3.3.3.3" } }), "3.3.3.3");
});

test("a KV failure fails open: the search is allowed and flagged degraded", async () => {
  const kv = { async kvIncr() { throw new Error("kv incr 503"); }, async kvExpire() {} };
  const v = await rl.checkSearchLimit(req("1.2.3.4"), { kv, now: NOW });
  assert.deepEqual(v, { allowed: true, degraded: true });
});

// ---- handler wiring ---------------------------------------------------------
function fakeRes() {
  const r = { headers: {}, code: 0, body: null };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}

test("/api/search answers 429 + Retry-After when the limiter refuses", async () => {
  let searched = 0;
  const h = search.createHandler({ authenticate: async () => ({}), store: memStore(), checkLimit: async () => ({ allowed: false, scope: "ip", retryAfterSec: 42 }), search: async () => { searched++; return []; } });
  const res = fakeRes();
  await h(req("1.2.3.4"), res);
  assert.equal(res.code, 429);
  assert.equal(res.headers["Retry-After"], "42");
  assert.deepEqual(res.body, { error: "rate_limited", scope: "ip", retryAfterSec: 42 });
  assert.equal(searched, 0, "YouTube must not be called when limited");
});

test("/api/search proxies normally when allowed, and skips the limiter on an empty query", async () => {
  let checks = 0;
  const h = search.createHandler({ kidCheck: async (ids) => Object.fromEntries(ids.map((id) => [id, { ok: true }])), authenticate: async () => ({}), store: memStore(), checkLimit: async () => { checks++; return { allowed: true }; }, search: async (q) => [{ id: "UC1", name: q }] });
  const ok = fakeRes();
  await h(req("1.2.3.4"), ok);
  assert.equal(ok.code, 200);
  assert.deepEqual(ok.body, { channels: [{ id: "UC1", name: "bluey" }], hidden: 0 });
  assert.equal(checks, 1);
  const empty = fakeRes();
  await h({ method: "GET", headers: {}, query: { q: "   " } }, empty);
  assert.equal(empty.code, 200);
  assert.deepEqual(empty.body, { channels: [] });
  assert.equal(checks, 1, "empty query must not touch the limiter");
});

test("/api/search serves a repeated query from the shared 24 h cache with no YouTube call", async () => {
  let searched = 0;
  let checks = 0;
  const store = memStore();
  const h = search.createHandler({ kidCheck: async (ids) => Object.fromEntries(ids.map((id) => [id, { ok: true }])), authenticate: async () => ({}), store, checkLimit: async () => { checks++; return { allowed: true }; }, search: async (q) => { searched++; return [{ id: "UC1", name: q }]; } });
  const a = fakeRes();
  await h({ method: "GET", headers: {}, query: { q: "Bluey" } }, a);
  const b = fakeRes();
  await h({ method: "GET", headers: {}, query: { q: "  bluey " } }, b);
  assert.equal(searched, 1);
  assert.equal(checks, 1, "a cache hit uses no rate-limit slot");
  assert.deepEqual(b.body.channels, [{ id: "UC1", name: "Bluey" }]);
  assert.equal(store.ttl.get([...store.ttl.keys()].find((k) => k.startsWith("bobotv:search2:"))), 86400);
});

test("/api/search refuses an unsigned request", async () => {
  const h = search.createHandler({ store: memStore(), checkLimit: async () => ({ allowed: true }), search: async () => [] });
  const res = fakeRes();
  await h({ method: "GET", headers: {}, query: { q: "x" } }, res);
  assert.equal(res.code, 401);
});

test("/api/search shows only channels that pass the kid check and counts the rest", async () => {
  const store = memStore();
  const h = search.createHandler({
    authenticate: async () => ({}), store, checkLimit: async () => ({ allowed: true }),
    search: async () => [{ id: "UCkids", name: "Kids" }, { id: "UCadult", name: "Adult" }, { id: "UCcached", name: "Cached" }],
    kidCheck: async (ids) => { assert.deepEqual(ids, ["UCkids", "UCadult"], "a cached verdict is not checked again"); return { UCkids: { ok: true }, UCadult: { ok: false, share: 0.1 } }; }
  });
  await store.set("bobotv:kid:UCcached", JSON.stringify({ ok: true }));
  const r = fakeRes();
  await h({ method: "GET", headers: {}, query: { q: "songs" } }, r);
  assert.equal(r.code, 200);
  assert.deepEqual(r.body.channels.map((c) => c.id), ["UCkids", "UCcached"]);
  assert.equal(r.body.hidden, 1);
  assert.equal(store.ttl.get("bobotv:kid:UCadult"), 7 * 86400);
});

test("/api/search shows nothing when the kid check cannot run", async () => {
  const h = search.createHandler({
    authenticate: async () => ({}), store: memStore(), checkLimit: async () => ({ allowed: true }),
    search: async () => [{ id: "UC1", name: "X" }], kidCheck: async () => { throw new Error("quota"); }
  });
  const r = fakeRes();
  await h({ method: "GET", headers: {}, query: { q: "x" } }, r);
  assert.equal(r.code, 503);
  assert.equal(r.body.error, "kid_check_unavailable");
});

test("/api/search?channel= answers the kid check for one channel", async () => {
  const h = search.createHandler({
    authenticate: async () => ({}), store: memStore(), checkLimit: async () => ({ allowed: true }), search: async () => [],
    kidCheck: async (ids) => ({ [ids[0]]: { ok: false, madeForKids: false, share: 0.3 } })
  });
  const r = fakeRes();
  await h({ method: "GET", headers: {}, query: { channel: "UC" + "a".repeat(22) } }, r);
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, { channel: "UC" + "a".repeat(22), ok: false, madeForKids: false, share: 0.3 });
  const bad = fakeRes();
  await h({ method: "GET", headers: {}, query: { channel: "nope" } }, bad);
  assert.equal(bad.code, 400);
});
