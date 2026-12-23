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

function setup(kidCheck) {
  const store = memStore();
  const deps = { store, now: () => NOW, kidCheck: kidCheck || (async (ids) => Object.fromEntries(ids.map((id) => [id, { ok: true }]))) };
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

// ---- security review fixes (2026-12-22) ------------------------------------------
test("a join with an enrolled device ID but another key is refused and the device stays in its family", async () => {
  const env = setup();
  const owner = device("tv", 1);
  const victim = device("and", 2);
  await startFamily(env, owner);
  assert.equal((await addDevice(env, owner, victim)).code, 200);
  const attacker = device("web", 3);
  await startFamily(env, attacker);
  const code = await call(env.family, signed(attacker, "POST", "/api/family?action=code"));
  const forged = { deviceId: victim.deviceId, deviceKey: attacker.deviceKey };
  const r = await call(env.family, plain("POST", "/api/family?action=join", Object.assign({ code: code.body.code }, forged)));
  assert.equal(r.code, 409);
  assert.equal(r.body.error, "device_taken");
  const still = await call(env.family, signed(victim, "GET", "/api/family"));
  assert.equal(still.code, 200);
  assert.equal(still.body.devices.length, 2);
  // The same device with its own key can still join again.
  const code2 = await call(env.family, signed(attacker, "POST", "/api/family?action=code"));
  assert.equal((await call(env.family, plain("POST", "/api/family?action=join", Object.assign({ code: code2.body.code }, victim)))).code, 200);
});

test("wrong join codes sent at the same moment cannot pass the per-IP limit; a good join gives its count back", async () => {
  const env = setup();
  const tries = [];
  for (let i = 0; i < 25; i++) tries.push(joinFrom(env, String(100000 + i), device("web", 400 + i), "198.51.100.9"));
  const codes = (await Promise.all(tries)).map((r) => r.code);
  assert.equal(codes.filter((c) => c === 404).length, 10);
  assert.equal(codes.filter((c) => c === 429).length, 15);

  const env2 = setup();
  const owner = device("tv", 1);
  await startFamily(env2, owner);
  const code = await call(env2.family, signed(owner, "POST", "/api/family?action=code"));
  assert.equal((await joinFrom(env2, code.body.code, device("web", 9), "198.51.100.10")).code, 200);
  const ipKeys = Array.from(env2.store.map.keys()).filter((k) => k.indexOf("joinfail:ip:") !== -1);
  assert.deepEqual(ipKeys.map((k) => env2.store.map.get(k)), ["0"]);
});

test("a save that would show a 51st channel is refused with channel_limit; hidden channels do not count", async () => {
  const env = setup();
  const a = device("tv", 1);
  await startFamily(env, a);
  const fifty = [];
  for (let i = 1; i <= 50; i++) fifty.push({ id: UC(i), name: "c" + i });
  assert.equal((await call(env.family, signed(a, "POST", "/api/family?action=save", { added: fifty, hidden: [] }))).code, 200);
  const r = await call(env.family, signed(a, "POST", "/api/family?action=save", { added: fifty.concat([{ id: UC(51), name: "x" }]), hidden: [] }));
  assert.equal(r.code, 409);
  assert.equal(r.body.error, "channel_limit");
  assert.equal(r.body.maxChannels, 50);
  // Hide one, then a new one fits.
  const ok = await call(env.family, signed(a, "POST", "/api/family?action=save", { added: fifty.concat([{ id: UC(51), name: "x" }]), hidden: [UC(1)] }));
  assert.equal(ok.code, 200);
  // Hidden channels are not followed, so the daily crawl skips them.
  const subs = await env.store.smembers("bobotv:subscribed");
  assert.equal(subs.length, 50);
  assert.equal(subs.indexOf(UC(1)), -1);
});

test("channel ids that are not YouTube UC ids are dropped from saved state and never crawled", async () => {
  const env = setup();
  const a = device("tv", 1);
  await startFamily(env, a);
  const bad = [{ id: "UCshort", name: "a" }, { id: UC(1) + "&part=x", name: "b" }, { id: "../../x", name: "c" }, { id: UC(2), name: "ok" }, { id: UC(2), name: "dup" }];
  assert.equal((await call(env.family, signed(a, "POST", "/api/family?action=save", { added: bad, hidden: ["nope", UC(9)] }))).code, 200);
  const state = (await call(env.family, signed(a, "GET", "/api/family"))).body;
  assert.deepEqual(state.added.map((c) => c.id), [UC(2)]);
  assert.deepEqual(state.hidden, [UC(9)]);
  assert.deepEqual(await env.store.smembers("bobotv:subscribed"), [UC(2)]);
  process.env.CRON_SECRET = "cron-secret";
  // A bad id that is already in the set (old data) is skipped by the daily crawl.
  await env.store.sadd("bobotv:subscribed", "bad&id");
  const seen = [];
  const crawl = env.crawl(async (id) => { seen.push(id); return { crawledAt: new Date(NOW).toISOString(), videos: [] }; });
  const all = await call(crawl, plain("GET", "/api/crawl?all=1", undefined, { authorization: "Bearer " + process.env.CRON_SECRET }));
  assert.equal(all.code, 200, JSON.stringify(all.body));
  assert.deepEqual(seen, [UC(2)]);
  assert.equal(all.body.crawled["bad&id"], "skipped");
});

test("a save with an oversized list is refused before any work", async () => {
  const env = setup();
  const a = device("tv", 1);
  await startFamily(env, a);
  const huge = [];
  for (let i = 0; i < 1101; i++) huge.push({ id: UC(i), name: "x" });
  const t = Date.now();
  const r = await call(env.family, signed(a, "POST", "/api/family?action=save", { added: huge, hidden: [] }));
  assert.equal(r.code, 400);
  assert.equal(r.body.error, "bad_body");
  assert.ok(Date.now() - t < 500);
});

test("two saves from one family at the same moment: one waits (409 busy) and no removed channel stays followed", async () => {
  const env = setup();
  const a = device("tv", 1);
  await startFamily(env, a);
  const one = [UC(1), UC(2)].map((id) => ({ id, name: id }));
  const two = [UC(3), UC(4)].map((id) => ({ id, name: id }));
  const [r1, r2] = await Promise.all([
    call(env.family, signed(a, "POST", "/api/family?action=save", { added: one, hidden: [] })),
    call(env.family, signed(a, "POST", "/api/family?action=save", { added: two, hidden: [] }))
  ]);
  const codes = [r1.code, r2.code].sort();
  assert.deepEqual(codes, [200, 409]);
  assert.equal((r1.code === 409 ? r1 : r2).body.error, "busy");
  const saved = (await call(env.family, signed(a, "GET", "/api/family"))).body.added.map((c) => c.id).sort();
  assert.deepEqual((await env.store.smembers("bobotv:subscribed")).sort(), saved);
  assert.equal(env.store.map.has("bobotv:lock:save:" + (await call(env.family, signed(a, "GET", "/api/family"))).body.familyId), false);
});

test("a device removed from its family cannot save, and a save never releases another save's lock", async () => {
  const env = setup();
  const owner = device("tv", 1);
  const other = device("and", 2);
  const fam = await startFamily(env, owner);
  assert.equal((await addDevice(env, owner, other)).code, 200);
  // Simulate removal landing after authentication: the family record no longer lists the device.
  const auth = { familyId: fam.familyId, deviceId: other.deviceId };
  const famApi = require("../api/_family.cjs");
  const loaded = await famApi.loadFamily(env.store, fam.familyId);
  await call(env.family, signed(owner, "POST", "/api/family?action=remove", { deviceId: other.deviceId }));
  const okKid = { kidCheck: async (ids) => Object.fromEntries(ids.map((id) => [id, { ok: true }])) };
  await assert.rejects(famApi.saveState(env.store, loaded, { added: [{ id: UC(1), name: "x" }], hidden: [] }, auth, okKid), (e) => e.code === "unknown_device");
  assert.deepEqual(await env.store.smembers("bobotv:subscribed"), []);
  // Another save's lock (different token) survives our release.
  const lock = "bobotv:lock:save:" + fam.familyId;
  const origSetNX = env.store.setNX;
  env.store.setNX = async function (k, v, s) { const ok = await origSetNX.call(this, k, v, s); if (k === lock) env.store.map.set(lock, "someone-else"); return ok; };
  // A save that lost its lock does not write, and keeps the other save's lock.
  await assert.rejects(famApi.saveState(env.store, loaded, { added: [], hidden: [] }, { familyId: fam.familyId, deviceId: owner.deviceId }, okKid), (e) => e.code === "busy");
  assert.equal(env.store.map.get(lock), "someone-else");
});

test("adding a channel that fails the kid check is refused; a channel already followed stays", async () => {
  const checked = [];
  const env = setup(async (ids) => { checked.push(...ids); return Object.fromEntries(ids.map((id) => [id, { ok: id !== UC(2), share: id === UC(2) ? 0.2 : 1 }])); });
  const a = device("tv", 1);
  await startFamily(env, a);
  const save = (added) => call(env.family, signed(a, "POST", "/api/family?action=save", { added }));
  assert.equal((await save([{ id: UC(1), name: "kids" }])).code, 200);
  const bad = await save([{ id: UC(1), name: "kids" }, { id: UC(2), name: "grown-up" }]);
  assert.equal(bad.code, 400);
  assert.equal(bad.body.error, "not_for_kids");
  assert.deepEqual(bad.body.channels, [UC(2)]);
  // A channel the family already follows is not checked again, even if it would fail now.
  env.store.map.set("bobotv:kid:" + UC(1), JSON.stringify({ ok: false }));
  assert.equal((await save([{ id: UC(1), name: "kids" }])).code, 200);
  assert.deepEqual(checked, [UC(1), UC(2)]);
});

test("the kid check uses the crawl's verdict, and a save fails closed when YouTube is down", async () => {
  const env = setup(async () => { throw new Error("quota"); });
  const a = device("tv", 1);
  await startFamily(env, a);
  env.store.map.set("bobotv:videos:" + UC(1), JSON.stringify({ channelName: "one", videos: [], kid: { ok: true } }));
  const ok = await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [{ id: UC(1), name: "one" }] }));
  assert.equal(ok.code, 200, "a crawled channel needs no YouTube call");
  const down = await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [{ id: UC(1), name: "one" }, { id: UC(3), name: "three" }] }));
  assert.equal(down.code, 503);
  assert.equal(down.body.error, "kid_check_unavailable");
});

test("a family starts with the starter keywords and can change them; the feed hides matches", async () => {
  const env = setup();
  const a = device("tv", 1);
  await startFamily(env, a);
  const fam = (await call(env.family, signed(a, "GET", "/api/family"))).body;
  assert.ok(fam.keywords.includes("ghost") && fam.keywords.includes("भूत"), "starter list");
  // Follow first; the channel's verdict turns to "fails" later (badge only).
  await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [{ id: UC(1), name: "one" }] }));
  env.store.map.set("bobotv:videos:" + UC(1), JSON.stringify({ channelName: "one", kid: { ok: false }, videos: [
    { id: "a", title: "Bath Song", text: "bath song a friendly ghost visits" },
    { id: "b", title: "Dino Dance", text: "dino dance", madeForKids: true },
    { id: "c", title: "Old cache: Witches Brew" }
  ] }));
  let feed = (await call(env.feed, signed(a, "GET", "/api/feed"))).body;
  assert.deepEqual(feed.pools[0].videos.map((v) => v.id), ["b"]);
  assert.deepEqual(feed.keywordBlocked.sort(), ["a", "c"], "description and title both match");
  assert.deepEqual(feed.notForKids, [UC(1)]);
  assert.equal(feed.pools[0].videos[0].text, undefined, "match text is never sent to a device");
  assert.equal(feed.pools[0].videos[0].madeForKids, undefined);

  // Save a new list: "dino" only. An older app that sends no keywords keeps it.
  await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [{ id: UC(1), name: "one" }], keywords: [" Dino ", "dino"] }));
  await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [{ id: UC(1), name: "one" }] }));
  assert.deepEqual((await call(env.family, signed(a, "GET", "/api/family"))).body.keywords, ["dino"]);
  feed = (await call(env.feed, signed(a, "GET", "/api/feed"))).body;
  assert.deepEqual(feed.pools[0].videos.map((v) => v.id), ["a", "c"]);
  // An empty list turns the filter off.
  await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [{ id: UC(1), name: "one" }], keywords: [] }));
  feed = (await call(env.feed, signed(a, "GET", "/api/feed"))).body;
  assert.equal(feed.pools[0].videos.length, 3);
});

test("a save may add at most 50 new channels, and uncached kid checks stop at 100 channels a day per family", async () => {
  let calls = 0;
  const env = setup(async (ids) => { calls++; return Object.fromEntries(ids.map((id) => [id, { ok: true }])); });
  const a = device("tv", 1);
  await startFamily(env, a);
  const many = Array.from({ length: 51 }, (_, i) => ({ id: UC(100 + i), name: "c" + i }));
  const big = await call(env.family, signed(a, "POST", "/api/family?action=save", { added: many }));
  assert.equal(big.code, 409);
  assert.ok(["too_many_new", "channel_limit"].includes(big.body.error), big.body.error);
  assert.equal(calls, 0, "refused before any YouTube call");
  const day = new Date().toISOString().slice(0, 10);
  const famId = [...env.store.map.keys()].find((k) => k.startsWith("bobotv:family:")).slice("bobotv:family:".length);
  env.store.map.set("bobotv:kidq:" + famId + ":" + day, "100");
  const over = await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [{ id: UC(200), name: "x" }] }));
  assert.equal(over.code, 429);
  assert.equal(env.store.map.get("bobotv:kidq:global:" + day), undefined, "a family over its cap leaves the global counter alone");
  env.store.map.set("bobotv:kidq:" + famId + ":" + day, "0");
  env.store.map.set("bobotv:kidq:global:" + day, "1000");
  const globalOver = await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [{ id: UC(202), name: "z" }] }));
  assert.equal(globalOver.code, 429, "the global cap applies too");
  // A cached verdict costs no quota, so that add still works.
  env.store.map.set("bobotv:kid:" + UC(201), JSON.stringify({ ok: true }));
  const cached = await call(env.family, signed(a, "POST", "/api/family?action=save", { added: [{ id: UC(201), name: "y" }] }));
  assert.equal(cached.code, 200);
});
