import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import crypto from "node:crypto";

const require = createRequire(import.meta.url);
process.env.BOBOTV_MASTER_KEY = crypto.randomBytes(32).toString("base64");
process.env.BOBOTV_ADMIN_TOKEN = "a".repeat(40);
const { memStore } = require("./helpers/memstore.cjs");
const c = require("../api/_crypto.cjs");
const familyApi = require("../api/family.js");
const feedApi = require("../api/feed.js");
const crawlApi = require("../api/crawl.js");

const NOW = Date.parse("2026-12-22T12:00:00Z");
const UC = (n) => "UC" + String(n).padStart(22, "0");

function device(kind, n) {
  const seed = crypto.createHash("sha256").update(kind + n).digest("hex");
  return {
    deviceId: kind + "-" + seed.slice(0, 40),
    deviceKey: crypto.createHash("sha256").update("k" + seed).digest("hex")
  };
}

function res() {
  return {
    code: 0, body: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(x) { this.code = x; return this; },
    json(b) { this.body = b; return this; }
  };
}

function signed(dev, method, url, body, time) {
  const text = body === undefined ? "" : JSON.stringify(body);
  const t = String(time === undefined ? NOW : time);
  const q = Object.fromEntries(new URL(url, "https://x").searchParams);
  return {
    method, url, query: q, body: text,
    headers: { "x-bobo-device": dev.deviceId, "x-bobo-time": t, "x-bobo-sig": c.sign(dev.deviceKey, method, url, t, text) }
  };
}

function plain(method, url, body, headers) {
  const q = Object.fromEntries(new URL(url, "https://x").searchParams);
  return { method, url, query: q, body: body === undefined ? "" : JSON.stringify(body), headers: headers || {} };
}

async function call(handler, req) { const r = res(); await handler(req, r); return r; }

function setup() {
  const store = memStore();
  const deps = { store, now: () => NOW };
  return {
    store,
    family: familyApi.createHandler(deps),
    feed: feedApi.createHandler(deps),
    crawl: (crawlFn) => crawlApi.createHandler(Object.assign({ crawl: crawlFn }, deps))
  };
}

async function startFamily(env, dev, name) {
  const r = await call(env.family, plain("POST", "/api/family?action=create", Object.assign({ name: name || "Living room" }, dev)));
  assert.equal(r.code, 200, JSON.stringify(r.body));
  return r.body;
}

async function addDevice(env, owner, dev) {
  const code = await call(env.family, signed(owner, "POST", "/api/family?action=code"));
  assert.equal(code.code, 200);
  return call(env.family, plain("POST", "/api/family?action=join", Object.assign({ code: code.body.code }, dev)));
}

test("a signed request passes; unsigned, forged and stale requests get 401", async () => {
  const env = setup();
  const tv = device("tv", 1);
  await startFamily(env, tv);
  assert.equal((await call(env.family, signed(tv, "GET", "/api/family"))).code, 200);
  assert.equal((await call(env.family, plain("GET", "/api/family"))).body.error, "unsigned");
  const forged = signed(tv, "GET", "/api/family");
  forged.headers["x-bobo-sig"] = c.sign("0".repeat(64), "GET", "/api/family", String(NOW), "");
  const f = await call(env.family, forged);
  assert.equal(f.code, 401);
  assert.equal(f.body.error, "bad_signature");
  const stale = await call(env.family, signed(tv, "GET", "/api/family", undefined, NOW - 6 * 60 * 1000));
  assert.equal(stale.code, 401);
  assert.equal(stale.body.error, "stale");
  assert.equal(stale.body.serverTime, NOW, "the client can correct its clock");
  // A signature covers the body: changing it after signing fails.
  const tampered = signed(tv, "POST", "/api/family?action=save", { added: [] });
  tampered.body = JSON.stringify({ added: [{ id: UC(1), name: "Evil" }] });
  assert.equal((await call(env.family, tampered)).code, 401);
  // An unknown device id gets 401 even with a well-formed signature.
  assert.equal((await call(env.feed, signed(device("web", 9), "GET", "/api/feed"))).body.error, "unknown_device");
});

test("a sixth device cannot join a family that has five devices", async () => {
  const env = setup();
  const owner = device("tv", 1);
  await startFamily(env, owner);
  for (let i = 2; i <= 5; i++) assert.equal((await addDevice(env, owner, device("web", i))).code, 200);
  const sixth = await addDevice(env, owner, device("and", 6));
  assert.equal(sixth.code, 409);
  assert.equal(sixth.body.error, "family_full");
  const state = await call(env.family, signed(owner, "GET", "/api/family"));
  assert.equal(state.body.devices.length, 5);
  // Removing a device frees a slot, and the removed key stops working at once.
  const gone = device("web", 2);
  assert.equal((await call(env.family, signed(owner, "POST", "/api/family?action=remove", { deviceId: gone.deviceId }))).code, 200);
  assert.equal((await call(env.family, signed(gone, "GET", "/api/family"))).code, 401);
  assert.equal((await addDevice(env, owner, device("and", 6))).code, 200);
});

test("join codes work once and a wrong code is refused", async () => {
  const env = setup();
  const owner = device("tv", 1);
  await startFamily(env, owner);
  const code = (await call(env.family, signed(owner, "POST", "/api/family?action=code"))).body.code;
  assert.match(code, /^[1-9][0-9]{5}$/);
  assert.equal(env.store.ttl.get("bobotv:pair:" + code), 600);
  assert.equal((await call(env.family, plain("POST", "/api/family?action=join", Object.assign({ code }, device("web", 2))))).code, 200);
  assert.equal((await call(env.family, plain("POST", "/api/family?action=join", Object.assign({ code }, device("web", 3))))).body.error, "bad_code");
  assert.equal((await call(env.family, plain("POST", "/api/family?action=join", Object.assign({ code: "123456" }, device("web", 4))))).code, 404);
});

test("family data is stored only as ciphertext", async () => {
  const env = setup();
  const tv = device("tv", 1);
  await startFamily(env, tv, "Kitchen tablet");
  await call(env.family, signed(tv, "POST", "/api/family?action=save", {
    added: [{ id: UC(1), name: "Secret Channel Name" }], hidden: [], blockedVideos: [], limits: { budgetMin: 60, bedtime: "20:00" }
  }));
  const raw = [...env.store.map.entries()].filter(([k]) => k.startsWith("bobotv:family:"));
  assert.equal(raw.length, 1);
  assert.doesNotMatch(raw[0][1], /Secret Channel Name|Kitchen tablet|20:00/);
  const back = await call(env.family, signed(tv, "GET", "/api/family"));
  assert.equal(back.body.added[0].name, "Secret Channel Name");
  assert.equal(back.body.limits.bedtime, "20:00");
});

test("adding a channel whose shared cache is under 24 hours old makes no YouTube call", async () => {
  const env = setup();
  const a = device("tv", 1);
  const b = device("web", 2);
  await startFamily(env, a);
  await startFamily(env, b);
  let calls = 0;
  const crawlFn = async (id) => { calls++; return { channelName: "Shared", crawledAt: new Date(NOW).toISOString(), videos: [{ id: "v1" }] }; };
  const crawl = env.crawl(crawlFn);
  const ch = { id: UC(7), name: "Shared" };
  await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [ch], hidden: [] }));
  const first = await call(crawl, signed(a, "POST", "/api/crawl?channel=" + ch.id));
  assert.equal(first.body.crawled, true);
  // Family B adds the same channel: the shared cache is fresh, so no new call.
  await call(env.family, signed(b, "POST", "/api/family?action=save", { added: [ch], hidden: [] }));
  const second = await call(crawl, signed(b, "POST", "/api/crawl?channel=" + ch.id));
  assert.equal(second.body.cached, true);
  assert.equal(calls, 1);
  assert.deepEqual(new Set(await env.store.smembers("bobotv:subs:" + ch.id)).size, 2);
  // Both families read the same cached videos.
  assert.equal((await call(env.feed, signed(b, "GET", "/api/feed"))).body.pools[0].videos[0].id, "v1");
  // A stale cache (over 24 hours) is crawled again.
  env.store.map.set("bobotv:videos:" + ch.id, JSON.stringify({ crawledAt: new Date(NOW - 25 * 3600e3).toISOString(), videos: [] }));
  assert.equal((await call(crawl, signed(b, "POST", "/api/crawl?channel=" + ch.id))).body.crawled, true);
  assert.equal(calls, 2);
});

test("a channel crawl is refused for a family that does not follow it, and while another crawl holds the lock", async () => {
  const env = setup();
  const a = device("tv", 1);
  await startFamily(env, a);
  const crawl = env.crawl(async () => ({ crawledAt: new Date(NOW).toISOString(), videos: [] }));
  assert.equal((await call(crawl, signed(a, "POST", "/api/crawl?channel=" + UC(3)))).code, 403);
  await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [{ id: UC(3), name: "x" }], hidden: [] }));
  await env.store.setNX("bobotv:lock:crawl:" + UC(3), "1", 120);
  assert.equal((await call(crawl, signed(a, "POST", "/api/crawl?channel=" + UC(3)))).body.busy, true);
});

test("the last family to unfollow a channel starts a 7-day expiry; a new follower cancels it", async () => {
  const env = setup();
  const a = device("tv", 1);
  await startFamily(env, a);
  const ch = { id: UC(5), name: "x" };
  await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [ch], hidden: [] }));
  assert.deepEqual(await env.store.smembers("bobotv:subscribed"), [ch.id]);
  await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [], hidden: [] }));
  assert.deepEqual(await env.store.smembers("bobotv:subscribed"), []);
  assert.equal(env.store.ttl.get("bobotv:videos:" + ch.id), 7 * 24 * 3600);
  await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [ch], hidden: [] }));
  assert.equal(env.store.ttl.has("bobotv:videos:" + ch.id), false);
});

test("the daily crawl visits each followed channel once, however many families follow it", async () => {
  const env = setup();
  const a = device("tv", 1);
  const b = device("web", 2);
  await startFamily(env, a);
  await startFamily(env, b);
  const both = [{ id: UC(1), name: "one" }, { id: UC(2), name: "two" }];
  await call(env.family, signed(a, "POST", "/api/family?action=save", { added: both, hidden: [] }));
  await call(env.family, signed(b, "POST", "/api/family?action=save", { added: both, hidden: [] }));
  const seen = [];
  const crawl = env.crawl(async (id) => { seen.push(id); return { crawledAt: new Date(NOW).toISOString(), videos: [] }; });
  process.env.CRON_SECRET = "cron-secret";
  const r = await call(crawl, plain("GET", "/api/crawl?all=1", undefined, { authorization: "Bearer cron-secret" }));
  assert.equal(r.code, 200);
  assert.deepEqual(seen.sort(), [UC(1), UC(2)]);
  assert.equal((await call(crawl, plain("GET", "/api/crawl?all=1", undefined, { authorization: "Bearer wrong" }))).code, 401);
});

test("hidden channels stay out of the feed", async () => {
  const env = setup();
  const a = device("tv", 1);
  await startFamily(env, a);
  env.store.map.set("bobotv:videos:" + UC(1), JSON.stringify({ channelName: "one", videos: [{ id: "a" }] }));
  env.store.map.set("bobotv:videos:" + UC(2), JSON.stringify({ channelName: "two", videos: [{ id: "b" }] }));
  await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [{ id: UC(1), name: "one" }, { id: UC(2), name: "two" }], hidden: [UC(2)] }));
  const pools = (await call(env.feed, signed(a, "GET", "/api/feed"))).body.pools;
  assert.deepEqual(pools.map((p) => p.channelId), [UC(1)]);
});

test("device data round-trips encrypted and stays separate per device", async () => {
  const env = setup();
  const tv = device("tv", 1);
  const phone = device("web", 2);
  await startFamily(env, tv);
  await addDevice(env, tv, phone);
  const data = { saved: [{ video: { id: "fav1", title: "Dino Song" }, savedAt: 1 }], progress: [{ id: "p1", t: 30 }], usage: { date: "2026-12-22", usedMin: 42, grantedMin: 0 }, updatedAt: 5 };
  assert.equal((await call(env.family, signed(tv, "POST", "/api/family?action=device", data))).code, 200);
  assert.doesNotMatch(env.store.map.get("bobotv:device:" + tv.deviceId), /Dino Song/);
  const back = await call(env.family, signed(tv, "GET", "/api/family?action=device"));
  assert.deepEqual(back.body, data);
  const other = await call(env.family, signed(phone, "GET", "/api/family?action=device"));
  assert.deepEqual(other.body.saved, []);
});

test("migrate moves the old household into a family once and issues a 1-hour join code", async () => {
  const env = setup();
  const old = { added: [{ id: UC(1), name: "one" }, { id: UC(2), name: "two" }], hidden: [UC(2)], blockedVideos: [], limits: { budgetMin: 180, bedtime: "23:55", bedtimeEnabled: true, overrideMin: 15 } };
  env.store.map.set("bobotv:channels", JSON.stringify(old));
  const admin = { "x-bobotv-admin": "a".repeat(40) };
  assert.equal((await call(env.family, plain("POST", "/api/family?action=migrate", undefined, { "x-bobotv-admin": "nope" }))).code, 401);
  const m1 = await call(env.family, plain("POST", "/api/family?action=migrate", undefined, admin));
  assert.equal(m1.code, 200);
  assert.equal(env.store.ttl.get("bobotv:pair:" + m1.body.code), 3600);
  const m2 = await call(env.family, plain("POST", "/api/family?action=migrate", undefined, admin));
  assert.equal(m2.body.familyId, m1.body.familyId, "a second run reuses the family");
  assert.equal(env.store.map.get("bobotv:channels"), JSON.stringify(old), "the old key stays untouched");
  const tv = device("tv", 1);
  const joined = await call(env.family, plain("POST", "/api/family?action=join", Object.assign({ code: m1.body.code }, tv)));
  assert.equal(joined.code, 200);
  assert.deepEqual(joined.body.added, old.added);
  assert.deepEqual(joined.body.hidden, old.hidden);
  assert.deepEqual(joined.body.limits, old.limits);
  const sum = await call(env.family, plain("POST", "/api/family?action=summary", undefined, admin));
  assert.equal(sum.body.channels, 2);
  assert.deepEqual(await env.store.smembers("bobotv:subs:" + UC(1)), [m1.body.familyId]);
});

test("a device that joins another family leaves its old one", async () => {
  const env = setup();
  const a = device("tv", 1);
  const b = device("web", 2);
  await startFamily(env, a);
  await startFamily(env, b);
  assert.equal((await addDevice(env, a, b)).code, 200);
  const state = await call(env.family, signed(b, "GET", "/api/family"));
  assert.equal(state.body.devices.length, 2);
  assert.equal(state.body.devices.filter((d) => d.self).length, 1);
});

test("creating a family twice from the same device is refused", async () => {
  const env = setup();
  const a = device("tv", 1);
  await startFamily(env, a);
  const again = await call(env.family, plain("POST", "/api/family?action=create", a));
  assert.equal(again.code, 409);
  const bad = await call(env.family, plain("POST", "/api/family?action=create", { deviceId: "x", deviceKey: "y" }));
  assert.equal(bad.code, 400);
});

// ---- per-IP limits ---------------------------------------------------------------
function fromIp(req, ip) { req.headers["x-forwarded-for"] = ip; return req; }
function createFrom(env, dev, ip) {
  return call(env.family, fromIp(plain("POST", "/api/family?action=create", Object.assign({ name: "Home" }, dev)), ip));
}
function joinFrom(env, code, dev, ip) {
  return call(env.family, fromIp(plain("POST", "/api/family?action=join", Object.assign({ code: code }, dev)), ip));
}

test("one IP can start at most 3 families a day; another IP still can", async () => {
  const env = setup();
  for (let i = 1; i <= 3; i++) assert.equal((await createFrom(env, device("web", 100 + i), "203.0.113.7")).code, 200);
  const fourth = await createFrom(env, device("web", 104), "203.0.113.7");
  assert.equal(fourth.code, 429);
  assert.equal(fourth.body.error, "too_many_families");
  assert.equal((await createFrom(env, device("web", 105), "198.51.100.9")).code, 200);
  // Only the hash of the IP is stored, never the address itself.
  const keys = Array.from(env.store.map.keys()).join(" ");
  assert.ok(keys.indexOf("203.0.113.7") === -1);
  assert.ok(/bobotv:rl:create:ip:[0-9a-f]{16}:/.test(keys));
});

test("10 wrong codes from one IP block it for the window, even with a right code; another IP can join", async () => {
  const env = setup();
  const owner = device("tv", 1);
  await startFamily(env, owner);
  const code = (await call(env.family, signed(owner, "POST", "/api/family?action=code"))).body.code;
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 10; i++) assert.equal((await joinFrom(env, wrong, device("web", 2), "203.0.113.7")).body.error, "bad_code");
  const eleventh = await joinFrom(env, code, device("web", 2), "203.0.113.7");
  assert.equal(eleventh.code, 429);
  assert.equal(eleventh.body.error, "too_many_attempts");
  assert.equal((await joinFrom(env, code, device("web", 3), "198.51.100.9")).code, 200);
});

test("the IP checks let requests through when the store fails on them", async () => {
  const env = setup();
  const incr = env.store.incr;
  env.store.incr = async function (k) { if (k.indexOf(":ip:") !== -1) throw new Error("kv down"); return incr.call(this, k); };
  for (let i = 1; i <= 5; i++) assert.equal((await createFrom(env, device("web", 200 + i), "203.0.113.7")).code, 200);
});
