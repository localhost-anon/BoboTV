import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import crypto from "node:crypto";

const require = createRequire(import.meta.url);
process.env.BOBOTV_MASTER_KEY = process.env.BOBOTV_MASTER_KEY || crypto.randomBytes(32).toString("base64");
process.env.BOBOTV_ADMIN_TOKEN = "a".repeat(40);

const { memStore } = require("./helpers/memstore.cjs");
const c = require("../api/_crypto.cjs");
const ops = require("../api/_ops.cjs");
const familyApi = require("../api/family.js");
const feedApi = require("../api/feed.js");
const crawlApi = require("../api/crawl.js");
const searchApi = require("../api/search.js");
const reportApi = require("../api/report.js");
const adminApi = require("../api/admin.js");

const NOW = Date.parse("2026-12-22T12:00:00Z");
const TODAY = "2026-12-22";
const ADMIN = { "x-bobotv-admin": "a".repeat(40) };
const UC = (n) => "UC" + String(n).padStart(22, "0");

function device(kind, n) {
  const seed = crypto.createHash("sha256").update("ops" + kind + n).digest("hex");
  return { deviceId: kind + "-" + seed.slice(0, 40), deviceKey: crypto.createHash("sha256").update("k" + seed).digest("hex") };
}
function res() {
  return {
    code: 0, body: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(x) { this.code = x; return this; },
    json(b) { this.body = b; return this; }
  };
}
function signed(dev, method, url, body, ip) {
  const text = body === undefined ? "" : JSON.stringify(body);
  const t = String(NOW);
  const q = Object.fromEntries(new URL(url, "https://x").searchParams);
  return {
    method, url, query: q, body: text,
    headers: { "x-forwarded-for": ip || "203.0.113.1", "x-bobo-device": dev.deviceId, "x-bobo-time": t, "x-bobo-sig": c.sign(dev.deviceKey, method, url, t, text) }
  };
}
function plain(method, url, body, headers) {
  const q = Object.fromEntries(new URL(url, "https://x").searchParams);
  return { method, url, query: q, body: body === undefined ? "" : JSON.stringify(body), headers: Object.assign({ "x-forwarded-for": "203.0.113.1" }, headers || {}) };
}
async function call(handler, req) { const r = res(); await handler(req, r); return r; }

function setup() {
  const store = memStore();
  ops.forgetCache(store);
  let t = NOW;
  const deps = { store, now: () => t, kidCheck: async (ids) => Object.fromEntries(ids.map((id) => [id, { ok: true }])) };
  return {
    store,
    advance(ms) { t += ms; },
    family: familyApi.createHandler(deps),
    feed: feedApi.createHandler(deps),
    crawl: crawlApi.createHandler(Object.assign({ crawl: async () => ({ channelName: "x", crawledAt: new Date(NOW).toISOString(), videos: [] }) }, deps)),
    search: searchApi.createHandler(Object.assign({ search: async () => [], checkLimit: async () => ({ allowed: true }) }, deps)),
    report: reportApi.createHandler(deps),
    admin: adminApi.createHandler(deps)
  };
}
async function startFamily(env, dev, ip) {
  const r = await call(env.family, plain("POST", "/api/family?action=create", Object.assign({ name: "Home" }, dev), { "x-forwarded-for": ip || "203.0.113.1" }));
  assert.equal(r.code, 200, JSON.stringify(r.body));
  return r.body;
}
async function addDevice(env, owner, dev, ip) {
  const code = await call(env.family, signed(owner, "POST", "/api/family?action=code"));
  return call(env.family, plain("POST", "/api/family?action=join", Object.assign({ code: code.body.code }, dev), { "x-forwarded-for": ip || "203.0.113.1" }));
}
function admin(env, action, body) { return call(env.admin, plain("POST", "/api/admin?action=" + action, body, ADMIN)); }

test("a blocked device gets 403 blocked on signed family, feed, search, crawl and report calls; unblock restores it", async () => {
  const env = setup();
  const tv = device("tv", 1);
  const phone = device("and", 2);
  await startFamily(env, tv);
  assert.equal((await addDevice(env, tv, phone)).code, 200);
  await call(env.family, signed(tv, "POST", "/api/family?action=save", { added: [{ id: UC(1), name: "A" }], hidden: [], blockedVideos: [], limits: null }));

  assert.equal((await admin(env, "block", { deviceId: phone.deviceId, reason: "test" })).code, 200);
  const calls = [
    [env.family, signed(phone, "GET", "/api/family")],
    [env.feed, signed(phone, "GET", "/api/feed")],
    [env.search, signed(phone, "GET", "/api/search?q=cats")],
    [env.crawl, signed(phone, "POST", "/api/crawl?channel=" + UC(1))],
    [env.report, signed(phone, "POST", "/api/report", { type: "feed_failed" })]
  ];
  for (const [h, req] of calls) {
    const r = await call(h, req);
    assert.equal(r.code, 403, req.url);
    assert.equal(r.body.error, "blocked", req.url);
    assert.equal(r.body.review, "none");
  }
  // The other device in the family keeps working.
  assert.equal((await call(env.feed, signed(tv, "GET", "/api/feed"))).code, 200);

  assert.equal((await admin(env, "unblock", { deviceId: phone.deviceId })).code, 200);
  assert.equal((await call(env.feed, signed(phone, "GET", "/api/feed"))).code, 200);
});

test("create and join from a blocked device's last IP are refused for 7 days; other IPs still work", async () => {
  const env = setup();
  const bad = device("web", 1);
  await startFamily(env, bad, "198.51.100.7");
  await call(env.feed, signed(bad, "GET", "/api/feed", undefined, "198.51.100.7"));
  const blocked = await admin(env, "block", { deviceId: bad.deviceId });
  assert.equal(blocked.body.ipBlocked, true);
  assert.equal(blocked.body.ipBlockDays, 7);
  assert.equal(env.store.ttl.get("bobotv:blocked:ip:" + require("../api/_ratelimit.cjs").hashIp("198.51.100.7")), 7 * 86400);

  // A fresh device ID from the same IP cannot start a family.
  const fresh = device("web", 2);
  const r = await call(env.family, plain("POST", "/api/family?action=create", Object.assign({ name: "x" }, fresh), { "x-forwarded-for": "198.51.100.7" }));
  assert.equal(r.code, 403);
  assert.equal(r.body.error, "blocked");
  // ...nor join one.
  const owner = device("tv", 3);
  await startFamily(env, owner, "192.0.2.9");
  const j = await addDevice(env, owner, device("web", 4), "198.51.100.7");
  assert.equal(j.code, 403);
  assert.equal(j.body.error, "blocked");
  // The blocked device itself, from any IP, cannot join either.
  assert.equal((await addDevice(env, owner, bad, "192.0.2.50")).body.error, "blocked");
  // Another IP is not affected.
  assert.equal((await addDevice(env, owner, device("web", 5), "192.0.2.10")).code, 200);
});

test("create, join and signed requests update the daily counts by device kind", async () => {
  const env = setup();
  const tv = device("tv", 1);
  await startFamily(env, tv);
  await addDevice(env, tv, device("and", 2));
  await addDevice(env, tv, device("web", 3));
  await startFamily(env, device("web", 4), "192.0.2.4");
  await call(env.feed, signed(tv, "GET", "/api/feed"));

  const day = env.store.hashes.get("bobotv:stats:day:" + TODAY);
  assert.equal(day["create tv"], "1");
  assert.equal(day["create web"], "1");
  assert.equal(day["join and"], "1");
  assert.equal(day["join web"], "1");
  assert.equal(day["feed 200"], "1");

  const s = (await admin(env, "stats", { days: 3 })).body;
  assert.equal(s.totals.families, 2);
  assert.deepEqual(s.totals.devices, { tv: 1, and: 1, atv: 0, web: 2 });
  assert.deepEqual(s.activeLast7Days, { tv: 1, and: 1, atv: 0, web: 2 });
  assert.deepEqual(s.days[0].newFamilies, { tv: 1, and: 0, atv: 0, web: 1 });
  assert.deepEqual(s.days[0].joinedDevices, { tv: 0, and: 1, atv: 0, web: 1 });
  assert.equal(s.days.length, 3);

  const rec = env.store.hashes.get("bobotv:ops:dev:" + tv.deviceId);
  assert.equal(rec.kind, "tv");
  assert.ok(rec.firstSeen && rec.lastSeen);
  assert.equal(rec.ip.length, 16, "the IP is kept as a short hash");
  assert.ok(!/203\.0\.113/.test(JSON.stringify(rec)), "never the raw IP");
  assert.equal(env.store.ttl.get("bobotv:ops:dev:" + tv.deviceId), 30 * 86400);
});

test("failed API calls are counted per route and status for the day", async () => {
  const env = setup();
  const tv = device("tv", 1);
  await startFamily(env, tv);
  await call(env.feed, plain("GET", "/api/feed"));                       // 401 unsigned
  await call(env.family, plain("POST", "/api/family?action=join", Object.assign({ code: "000000" }, device("web", 2)))); // 404
  await call(env.crawl, signed(tv, "POST", "/api/crawl?channel=" + UC(9))); // 403 not followed
  const e = (await admin(env, "errors", { days: 1 })).body;
  const map = Object.fromEntries(e.api.map((x) => [x.key, x.count]));
  assert.equal(map["feed 401"], 1);
  assert.equal(map["family 404"], 1);
  assert.equal(map["crawl 403"], 1);
  assert.equal(map["family 200"], undefined, "successes are not errors");
});

test("app error reports are counted by type, keep no free text, and stop after 20 per device per day", async () => {
  const env = setup();
  const tv = device("tv", 1);
  await startFamily(env, tv);
  const send = (body) => call(env.report, signed(tv, "POST", "/api/report", body));
  const ok = await send({ type: "player_error", screen: "player", platform: "tizen", version: "1.0.0", title: "Secret video", videoId: "abc" });
  assert.equal(ok.code, 200);
  assert.equal((await send({ type: "Bad Type!" })).code, 400);
  for (let i = 0; i < 19; i++) await send({ type: "feed_failed", screen: "home", platform: "web", version: "1.0.0" });
  const over = await send({ type: "feed_failed" });
  assert.equal(over.code, 429);

  const e = (await admin(env, "errors", { days: 1 })).body;
  const app = Object.fromEntries(e.app.map((x) => [x.key, x.count]));
  assert.equal(app["player_error player tizen 1.0.0"], 1);
  assert.equal(app["feed_failed home web 1.0.0"], 19);
  assert.ok(!JSON.stringify(env.store.hashes.get("bobotv:stats:apperr:" + TODAY)).includes("Secret"), "titles are never stored");
  assert.equal(env.store.hashes.get("bobotv:ops:dev:" + tv.deviceId).appErrors, "20");
});

test("a blocked device can file one review request, and the admin list shows it", async () => {
  const env = setup();
  const tv = device("tv", 1);
  await startFamily(env, tv);
  // A device that is not blocked cannot file one.
  assert.equal((await call(env.report, signed(tv, "POST", "/api/report?action=review", { message: "hi" }))).body.error, "not_blocked");

  await admin(env, "block", { deviceId: tv.deviceId });
  const first = await call(env.report, signed(tv, "POST", "/api/report?action=review", { message: "We are a real family.\nPlease check." }));
  assert.equal(first.code, 200);
  assert.equal(first.body.alreadySent, false);
  const again = await call(env.report, signed(tv, "POST", "/api/report?action=review", { message: "again" }));
  assert.equal(again.body.alreadySent, true);
  // The blocked reply now says a review was asked for.
  assert.equal((await call(env.feed, signed(tv, "GET", "/api/feed"))).body.review, "sent");

  const list = (await admin(env, "reviews")).body.reviews;
  assert.equal(list.length, 1);
  assert.equal(list[0].deviceId, tv.deviceId);
  assert.equal(list[0].kind, "tv");
  assert.equal(list[0].message, "We are a real family. Please check.");

  // A never-enrolled device on a blocked IP can ask too, with its ID in the body.
  const fresh = device("web", 9);
  const r = await call(env.report, plain("POST", "/api/report?action=review", { deviceId: fresh.deviceId, message: "new phone" }));
  assert.equal(r.code, 200);
  // An enrolled device cannot skip its signature.
  assert.equal((await call(env.report, plain("POST", "/api/report?action=review", { deviceId: tv.deviceId }))).code, 401);
  assert.equal((await admin(env, "reviews")).body.reviews.length, 2);

  // Unblock closes the request.
  await admin(env, "unblock", { deviceId: tv.deviceId });
  assert.equal((await admin(env, "reviews")).body.reviews.length, 1);
});

test("an IP or device over an abuse threshold is flagged, not blocked", async () => {
  const env = setup();
  const tv = device("tv", 1);
  await startFamily(env, tv);
  // Forged signatures that name the real TV count against the sender's IP.
  for (let i = 0; i < ops.FLAG_AT.bad_signature; i++) {
    const req = signed(tv, "GET", "/api/feed", undefined, "198.51.100.66");
    req.headers["x-bobo-sig"] = "0".repeat(64);
    await call(env.feed, req);
  }
  for (let i = 0; i < ops.FLAG_AT.forbidden; i++) await call(env.crawl, signed(tv, "POST", "/api/crawl?channel=" + UC(i + 1)));
  const f = (await admin(env, "flagged")).body.flagged;
  const ipHash = require("../api/_ratelimit.cjs").hashIp("198.51.100.66");
  assert.ok(f.some((x) => x.who === "ip:" + ipHash && x.reason === "bad_signature"), JSON.stringify(f));
  assert.ok(f.some((x) => x.who === "dev:" + tv.deviceId && x.reason === "forbidden"));
  assert.ok(!f.some((x) => x.who === "dev:" + tv.deviceId && x.reason === "bad_signature"), "a forged request never flags the device it names");
  assert.ok(f.every((x) => x.blocked === false));
  // Nothing was blocked automatically.
  assert.equal((await call(env.feed, signed(tv, "GET", "/api/feed"))).code, 200);
  assert.equal((env.store.sets.get("bobotv:blocked:devices") || new Set()).size, 0);
});

test("two blocked devices on one IP: unblocking one keeps the IP block until the other is unblocked", async () => {
  const env = setup();
  const a = device("web", 1);
  const b = device("web", 2);
  const ip = "198.51.100.20";
  // Two families started from the same IP (say, two homes behind one carrier NAT).
  await startFamily(env, a, ip);
  await startFamily(env, b, ip);
  await admin(env, "block", { deviceId: a.deviceId });
  await admin(env, "block", { deviceId: b.deviceId });
  const create = () => call(env.family, plain("POST", "/api/family?action=create", Object.assign({ name: "x" }, device("web", 99)), { "x-forwarded-for": ip }));

  await admin(env, "unblock", { deviceId: a.deviceId });
  assert.equal((await create()).body.error, "blocked", "b still holds the IP block");
  await admin(env, "unblock", { deviceId: b.deviceId });
  assert.equal((await create()).code, 200, "the IP block lifts with the last device");
});

test("review notes and block reasons are stored without control or text-direction characters", async () => {
  const env = setup();
  const tv = device("tv", 1);
  await startFamily(env, tv);
  await admin(env, "block", { deviceId: tv.deviceId, reason: "spam\u001b[2J" });
  await call(env.report, signed(tv, "POST", "/api/report?action=review", { message: "hi\u001b[31m red\u202eevil\u200b\u0007" }));
  const note = (await admin(env, "reviews")).body.reviews[0].message;
  assert.ok(!/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e]/.test(note), JSON.stringify(note));
  assert.match(note, /hi \[31m red evil/);
  const info = JSON.parse(env.store.map.get("bobotv:blocked:info:" + tv.deviceId));
  assert.ok(!/\u001b/.test(info.reason));
});

test("create and join see a new block at once, even while the 60-second copy is old", async () => {
  const env = setup();
  const owner = device("tv", 1);
  await startFamily(env, owner);
  const late = device("web", 2);
  // Warm this server's copy of the block list before the block.
  await call(env.feed, signed(owner, "GET", "/api/feed"));
  // Another server (the admin function) adds the block.
  await env.store.sadd("bobotv:blocked:devices", late.deviceId);
  const j = await addDevice(env, owner, late);
  assert.equal(j.code, 403);
  assert.equal(j.body.error, "blocked");
});

test("every admin action refuses a request without the admin token", async () => {
  const env = setup();
  for (const action of ["stats", "errors", "devices", "device", "flagged", "reviews", "block", "unblock"]) {
    const none = await call(env.admin, plain("POST", "/api/admin?action=" + action, { deviceId: device("tv", 1).deviceId }));
    assert.equal(none.code, 401, action);
    const wrong = await call(env.admin, plain("POST", "/api/admin?action=" + action, {}, { "x-bobotv-admin": "b".repeat(40) }));
    assert.equal(wrong.code, 401, action);
  }
  assert.equal((env.store.sets.get("bobotv:blocked:devices") || new Set()).size, 0);
  assert.equal((await call(env.admin, plain("GET", "/api/admin?action=stats", undefined, ADMIN))).code, 405);
});

test("stats recording never breaks a request when the store fails", async () => {
  const env = setup();
  const tv = device("tv", 1);
  await startFamily(env, tv);
  env.store.pipeline = async () => { throw new Error("down"); };
  const r = await call(env.feed, signed(tv, "GET", "/api/feed"));
  assert.equal(r.code, 200);
});

test("an Android TV joins as kind atv, is named Android TV and is counted on its own", async () => {
  const env = setup();
  const tv = device("tv", 1);
  await startFamily(env, tv);
  const atv = device("atv", 2);
  const j = await addDevice(env, tv, atv);
  assert.equal(j.code, 200, JSON.stringify(j.body));
  assert.ok(j.body.devices.some((d) => d.kind === "atv" && d.name === "Android TV"));
  assert.equal((await call(env.feed, signed(atv, "GET", "/api/feed"))).code, 200);
  const s = (await admin(env, "stats", { days: 1 })).body;
  assert.equal(s.totals.devices.atv, 1);
  assert.equal(s.days[0].joinedDevices.atv, 1);
  assert.equal(s.activeLast7Days.atv, 1);
});

test("a sent report keeps its fixed fields for 30 days, 5 per device per day", async () => {
  const env = setup();
  const tv = device("tv", 1);
  await startFamily(env, tv);
  const send = (body) => call(env.report, signed(tv, "POST", "/api/report?action=diag", body));
  const ok = await send({
    kind: "playback", reason: "yt_150", stage: "playing", videoId: "abcDEF12345", title: "Dino Song",
    channelName: "Dino Channel", platform: "tizen", version: "1.1.0", userAgent: "Mozilla/5.0 Chrome/76",
    viewport: "1920x1080", online: true, elapsedMs: 4200, note: "x".repeat(900),
    progress: { secret: "history" }, saved: ["fav1"],
    recent: [{ at: "2026-12-22T11:59:00Z", type: "player_error", screen: "player", extra: "drop" }]
  });
  assert.equal(ok.code, 200);
  const key = "bobotv:diag:" + ok.body.id;
  assert.equal(env.store.ttl.get(key), 30 * 86400);
  const rec = JSON.parse(env.store.map.get(key));
  assert.equal(rec.deviceId, tv.deviceId);
  assert.equal(rec.kind, "tv");
  assert.equal(rec.report.reason, "yt_150");
  assert.equal(rec.report.title, "Dino Song");
  assert.equal(rec.report.online, true);
  assert.equal(rec.report.note.length, 500, "the note is cut to 500 characters");
  assert.equal(rec.report.progress, undefined, "unknown fields are dropped");
  assert.equal(rec.report.saved, undefined, "favorites are never stored");
  assert.deepEqual(rec.report.recent, [{ at: "2026-12-22T11:59:00Z", type: "player_error", screen: "player" }]);

  for (let i = 0; i < 4; i++) assert.equal((await send({ kind: "feedback", note: "n" + i })).code, 200);
  assert.equal((await send({ kind: "feedback" })).code, 429, "the 6th report of the day is refused");

  const list = (await admin(env, "diags", {})).body.reports;
  assert.equal(list.length, 5);
  assert.ok(list.every((r) => r.deviceId === tv.deviceId));
});

test("a sent report needs a signed device", async () => {
  const env = setup();
  const r = await call(env.report, { method: "POST", url: "/api/report?action=diag", query: { action: "diag" }, headers: {}, body: { kind: "feedback" } });
  assert.ok(r.code === 401 || r.code === 400, "unsigned report refused: " + r.code);
});
