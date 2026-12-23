// Operations data: adoption counts, errors, device activity, abuse flags and
// the admin block list (CommonJS). Everything here fails open: if the store
// fails, the request still gets its normal answer.
//
// Redis keys:
//   bobotv:stats:day:<YYYY-MM-DD>     hash, kept 400 days
//       "create <kind>" / "join <kind>"   new families and joined devices
//       "<route> <status>"                every API answer
//   bobotv:stats:active:<day>         set of device IDs seen that day, 35 days
//   bobotv:stats:apperr:<day>         hash "<type> <screen> <platform> <version>", 400 days
//   bobotv:ops:abuse:<day>            hash "<who> <reason>" -> count, 8 days
//                                     who = "dev:<deviceId>" or "ip:<ipHash>"
//   bobotv:ops:dev:<deviceId>         hash kind, family, firstSeen, lastSeen, ip,
//                                     requests, errors, appErrors; expires 30
//                                     days after the last activity (kept while blocked)
//   bobotv:ops:rep:<deviceId>:<day>   app error reports today (limit 20)
//   bobotv:blocked:devices            set of blocked device IDs
//   bobotv:blocked:info:<deviceId>    {at, reason, ip}
//   bobotv:blocked:ip:<ipHash>        set of blocked device IDs that last used this
//                                     IP: no create or join while it has members (7 days)
//   bobotv:appeal:<deviceId>          {deviceId, kind, message, at}, 30 days
//   bobotv:appeals                    set of device IDs with an open review request
const DAY_TTL_S = 400 * 86400;
const ACTIVE_TTL_S = 35 * 86400;
const ABUSE_TTL_S = 8 * 86400;
const DEVICE_TTL_S = 30 * 86400;
const IP_BLOCK_S = 7 * 86400;
const APPEAL_TTL_S = 30 * 86400;
const REPORTS_PER_DAY = 20;
const BLOCK_CACHE_MS = 60 * 1000;
const SEEN_EVERY_MS = 10 * 60 * 1000;
const MAX_APPEAL = 300;

// A device or IP over one of these counts in a day is flagged for review.
// Flags are hints: only the admin blocks.
const FLAG_AT = {
  bad_signature: 10,  // forged or broken signatures from one IP
  unknown_device: 30, // requests for devices that are not enrolled
  bad_code: 8,        // wrong join codes from one IP
  rate_limited: 5,    // 429 answers
  forbidden: 10,      // crawl of channels the family does not follow, bad input
  app_error: 20       // app error reports from one device
};

// Control, format and text-direction characters can rewrite a terminal or hide
// text. Free text from devices is stored without them.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
function cleanText(v, max) { return typeof v === "string" ? v.replace(UNSAFE, " ").replace(/\s+/g, " ").trim().slice(0, max) : ""; }

function day(now) { return new Date(now).toISOString().slice(0, 10); }
function dayBefore(now, n) { return day(now - n * 86400000); }

// ---- block list -----------------------------------------------------------------
// One cached copy per store, refreshed every 60 seconds, so a request costs no
// extra command most of the time. A block reaches every server within a minute.
const caches = new WeakMap();

async function blockedSet(store, now) {
  const hit = caches.get(store);
  if (hit && now - hit.at < BLOCK_CACHE_MS) return hit.ids;
  let ids = hit ? hit.ids : Object.create(null);
  try {
    const list = await store.smembers("bobotv:blocked:devices");
    ids = Object.create(null);
    list.forEach(function (id) { ids[id] = true; });
  } catch (e) { /* keep the last copy: fail open */ }
  caches.set(store, { at: now, ids: ids });
  return ids;
}
function forgetCache(store) { caches.delete(store); }

// opts.fresh reads the store directly (create and join are rare, so they see a
// new block at once). Signed calls use the 60-second copy.
async function isBlocked(store, deviceId, now, opts) {
  if (!deviceId) return false;
  if (opts && opts.fresh) {
    try { return !!(await store.sismember("bobotv:blocked:devices", deviceId)); } catch (e) { /* fall back to the copy */ }
  }
  return !!(await blockedSet(store, now))[deviceId];
}

async function ipBlocked(store, ipHash) {
  if (!ipHash) return false;
  try { return (await store.scard("bobotv:blocked:ip:" + ipHash)) > 0; } catch (e) { return false; }
}

async function block(store, deviceId, reason, now) {
  const rec = await store.hgetall("bobotv:ops:dev:" + deviceId).catch(function () { return {}; });
  const ip = rec.ip || "";
  await store.sadd("bobotv:blocked:devices", deviceId);
  await store.set("bobotv:blocked:info:" + deviceId, JSON.stringify({
    at: new Date(now).toISOString(), reason: cleanText(String(reason || ""), 200), ip: ip
  }));
  if (ip) {
    await store.sadd("bobotv:blocked:ip:" + ip, deviceId);
    await store.expire("bobotv:blocked:ip:" + ip, IP_BLOCK_S);
  }
  await store.persist("bobotv:ops:dev:" + deviceId);
  forgetCache(store);
  return { ok: true, deviceId: deviceId, ipBlocked: !!ip, ipBlockDays: ip ? IP_BLOCK_S / 86400 : 0 };
}

async function unblock(store, deviceId) {
  const raw = await store.get("bobotv:blocked:info:" + deviceId);
  let ip = "";
  try { ip = raw ? JSON.parse(raw).ip || "" : ""; } catch (e) { ip = ""; }
  await store.srem("bobotv:blocked:devices", deviceId);
  await store.del("bobotv:blocked:info:" + deviceId);
  if (ip) {
    // Lift the IP block only when no other blocked device used this IP.
    await store.srem("bobotv:blocked:ip:" + ip, deviceId);
    if ((await store.scard("bobotv:blocked:ip:" + ip)) === 0) await store.del("bobotv:blocked:ip:" + ip);
  }
  await store.del("bobotv:appeal:" + deviceId);
  await store.srem("bobotv:appeals", deviceId);
  await store.expire("bobotv:ops:dev:" + deviceId, DEVICE_TTL_S);
  forgetCache(store);
  return { ok: true, deviceId: deviceId };
}

// ---- review requests from blocked devices --------------------------------------
// One open request per device. The message is optional plain text.
async function fileAppeal(store, deviceId, message, now) {
  const text = cleanText(message, MAX_APPEAL);
  const kind = deviceId.slice(0, deviceId.indexOf("-"));
  const rec = JSON.stringify({ deviceId: deviceId, kind: kind, message: text, at: new Date(now).toISOString() });
  const fresh = await store.setNX("bobotv:appeal:" + deviceId, rec, APPEAL_TTL_S);
  if (fresh) await store.sadd("bobotv:appeals", deviceId);
  return { ok: true, alreadySent: !fresh };
}

async function appealStatus(store, deviceId) {
  try { return (await store.get("bobotv:appeal:" + deviceId)) ? "sent" : "none"; } catch (e) { return "none"; }
}

async function listAppeals(store) {
  const ids = await store.smembers("bobotv:appeals");
  const out = [];
  for (const id of ids) {
    const raw = await store.get("bobotv:appeal:" + id);
    if (!raw) { await store.srem("bobotv:appeals", id); continue; } // expired
    out.push(JSON.parse(raw));
  }
  return out.sort(function (a, b) { return a.at < b.at ? -1 : 1; });
}

// ---- recording ------------------------------------------------------------------
// Per server instance: when this instance last wrote a device's "seen" fields.
const seenAt = new Map();

function reasonOf(status, error) {
  if (status === 401 && (error === "bad_signature" || error === "unknown_device")) return error;
  if (status === 404 && error === "bad_code") return "bad_code";
  if (status === 429) return "rate_limited";
  if (status === 403 && error !== "blocked") return "forbidden";
  if (status === 400) return "forbidden";
  return "";
}

// info: {route, status, error, deviceId (proven by signature), claimed (a
// device ID from an enrollment body), kind, familyId, ipHash, enrolled:
// "create"|"join"}. Never throws.
async function record(store, info, now) {
  try {
    const d = day(now);
    const cmds = [];
    const dayKey = "bobotv:stats:day:" + d;
    cmds.push(["HINCRBY", dayKey, info.route + " " + info.status, 1]);
    if (info.enrolled && info.status === 200 && info.kind) {
      cmds.push(["HINCRBY", dayKey, info.enrolled + " " + info.kind, 1]);
    }
    cmds.push(["EXPIRE", dayKey, DAY_TTL_S]);

    const reason = reasonOf(info.status, info.error);
    if (reason) {
      // A bad signature proves nothing about the device ID it names, so it
      // counts against the IP. Other reasons count against a proven device.
      const who = info.deviceId && reason !== "bad_signature" && reason !== "unknown_device"
        ? "dev:" + info.deviceId : "ip:" + (info.ipHash || "unknown");
      const abuseKey = "bobotv:ops:abuse:" + d;
      cmds.push(["HINCRBY", abuseKey, who + " " + reason, 1]);
      cmds.push(["EXPIRE", abuseKey, ABUSE_TTL_S]);
    }

    const id = info.deviceId || (info.enrolled && info.status === 200 ? info.claimed : "");
    if (id) {
      const devKey = "bobotv:ops:dev:" + id;
      cmds.push(["HINCRBY", devKey, "requests", 1]);
      if (info.status >= 400) cmds.push(["HINCRBY", devKey, "errors", 1]);
      const last = seenAt.get(id) || 0;
      if (now - last >= SEEN_EVERY_MS || info.enrolled) {
        seenAt.set(id, now);
        if (seenAt.size > 5000) seenAt.clear();
        const fields = ["HSET", devKey, "lastSeen", new Date(now).toISOString(), "kind", id.slice(0, id.indexOf("-"))];
        if (info.ipHash) fields.push("ip", info.ipHash);
        if (info.familyId) fields.push("family", info.familyId.slice(0, 8));
        cmds.push(fields);
        cmds.push(["HSETNX", devKey, "firstSeen", new Date(now).toISOString()]);
        cmds.push(["SADD", "bobotv:stats:active:" + d, id]);
        cmds.push(["EXPIRE", "bobotv:stats:active:" + d, ACTIVE_TTL_S]);
        if (!(await isBlocked(store, id, now))) cmds.push(["EXPIRE", devKey, DEVICE_TTL_S]);
      }
    }
    await store.pipeline(cmds);
  } catch (e) { /* stats never break a request */ }
}

// Wraps an API handler. The handler writes into a buffer; the answer is
// recorded, then sent. req.boboOps (set by authenticate and enrollment)
// carries the device facts.
function withOps(route, handler, deps) {
  deps = deps || {};
  return async function (req, res) {
    const store = deps.store || require("./_kv.cjs").store;
    const now = deps.now || Date.now;
    const out = { code: 200, body: undefined };
    const buf = {
      setHeader: function (k, v) { res.setHeader(k, v); return buf; },
      status: function (code) { out.code = code; return buf; },
      json: function (body) { out.body = body; return buf; }
    };
    req.boboOps = req.boboOps || {};
    await handler(req, buf);
    const o = req.boboOps;
    let ipHash = o.ipHash;
    if (!ipHash) { try { const rl = require("./_ratelimit.cjs"); ipHash = rl.hashIp(rl.clientIp(req)); } catch (e) { ipHash = ""; } }
    await record(store, {
      route: route, status: out.code, error: out.body && out.body.error,
      deviceId: o.deviceId, claimed: o.claimed, kind: o.kind, familyId: o.familyId,
      ipHash: ipHash, enrolled: o.enrolled
    }, now());
    res.status(out.code).json(out.body === undefined ? null : out.body);
  };
}

// ---- app error reports -----------------------------------------------------------
const TYPE = /^[a-z][a-z0-9_]{0,39}$/;
function short(v, re, n) { const s = typeof v === "string" ? v.slice(0, n) : ""; return re.test(s) ? s : "-"; }

async function appError(store, deviceId, body, now) {
  const b = body && typeof body === "object" ? body : {};
  const type = short(b.type, TYPE, 40);
  if (type === "-") return { status: 400, body: { error: "bad_type" } };
  const d = day(now);
  const countKey = "bobotv:ops:rep:" + deviceId + ":" + d;
  const n = await store.incr(countKey);
  if (n === 1) await store.expire(countKey, 2 * 86400);
  if (n > REPORTS_PER_DAY) return { status: 429, body: { error: "rate_limited" } };
  const field = [type, short(b.screen, /^[a-z_]{1,20}$/, 20), short(b.platform, /^[a-z]{1,10}$/, 10), short(b.version, /^[0-9A-Za-z.\-]{1,20}$/, 20)].join(" ");
  await store.pipeline([
    ["HINCRBY", "bobotv:stats:apperr:" + d, field, 1],
    ["EXPIRE", "bobotv:stats:apperr:" + d, DAY_TTL_S],
    ["HINCRBY", "bobotv:ops:dev:" + deviceId, "appErrors", 1]
  ]);
  if (n === FLAG_AT.app_error) {
    await store.pipeline([["HINCRBY", "bobotv:ops:abuse:" + d, "dev:" + deviceId + " app_error", FLAG_AT.app_error], ["EXPIRE", "bobotv:ops:abuse:" + d, ABUSE_TTL_S]]);
  }
  return { status: 200, body: { ok: true } };
}

// ---- admin views -------------------------------------------------------------------
function countKinds(ids) {
  const out = { tv: 0, and: 0, atv: 0, web: 0 };
  ids.forEach(function (id) { const k = id.slice(0, id.indexOf("-")); if (out[k] !== undefined) out[k]++; });
  return out;
}

async function stats(store, now, days) {
  const n = Math.max(1, Math.min(90, Number(days) || 14));
  const families = (await store.keys("bobotv:family:*")).length;
  const deviceIds = (await store.keys("bobotv:device:*")).map(function (k) { return k.slice("bobotv:device:".length); });
  const rows = [];
  const week = Object.create(null);
  const month = Object.create(null);
  for (let i = 0; i < Math.max(n, 30); i++) {
    const d = dayBefore(now, i);
    const active = await store.smembers("bobotv:stats:active:" + d);
    active.forEach(function (id) { if (i < 7) week[id] = true; month[id] = true; });
    if (i >= n) continue;
    const h = await store.hgetall("bobotv:stats:day:" + d);
    let requests = 0; let errors = 0;
    const created = { tv: 0, and: 0, atv: 0, web: 0 };
    const joined = { tv: 0, and: 0, atv: 0, web: 0 };
    Object.keys(h).forEach(function (f) {
      const parts = f.split(" ");
      const v = Number(h[f]) || 0;
      if (parts[0] === "create" && created[parts[1]] !== undefined) created[parts[1]] += v;
      else if (parts[0] === "join" && joined[parts[1]] !== undefined) joined[parts[1]] += v;
      else if (/^[0-9]{3}$/.test(parts[1] || "")) { requests += v; if (Number(parts[1]) >= 500 || (Number(parts[1]) >= 400 && parts[1] !== "401")) errors += v; }
    });
    rows.push({ day: d, active: countKinds(active), newFamilies: created, joinedDevices: joined, requests: requests, errors: errors });
  }
  let reports = 0;
  try { reports = (await store.keys("bobotv:diag:*")).filter(function (k) { return k.indexOf("bobotv:diag:n:") !== 0; }).length; } catch (e) { reports = 0; }
  return {
    totals: { families: families, devices: countKinds(deviceIds), deviceCount: deviceIds.length, reports: reports },
    activeLast7Days: countKinds(Object.keys(week)),
    activeLast30Days: countKinds(Object.keys(month)),
    days: rows
  };
}

async function errors(store, now, days) {
  const n = Math.max(1, Math.min(90, Number(days) || 7));
  const api = Object.create(null);
  const app = Object.create(null);
  for (let i = 0; i < n; i++) {
    const d = dayBefore(now, i);
    const h = await store.hgetall("bobotv:stats:day:" + d);
    Object.keys(h).forEach(function (f) {
      const st = Number(f.split(" ")[1]);
      if (st >= 400) api[f] = (api[f] || 0) + (Number(h[f]) || 0);
    });
    const a = await store.hgetall("bobotv:stats:apperr:" + d);
    Object.keys(a).forEach(function (f) { app[f] = (app[f] || 0) + (Number(a[f]) || 0); });
  }
  function sorted(o) { return Object.keys(o).map(function (k) { return { key: k, count: o[k] }; }).sort(function (x, y) { return y.count - x.count; }); }
  return { days: n, api: sorted(api), app: sorted(app) };
}

async function flagged(store, now, days) {
  const n = Math.max(1, Math.min(8, Number(days) || 7));
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = dayBefore(now, i);
    const h = await store.hgetall("bobotv:ops:abuse:" + d);
    Object.keys(h).forEach(function (f) {
      const sp = f.lastIndexOf(" ");
      const who = f.slice(0, sp);
      const reason = f.slice(sp + 1);
      const count = Number(h[f]) || 0;
      if (FLAG_AT[reason] && count >= FLAG_AT[reason]) out.push({ day: d, who: who, reason: reason, count: count, threshold: FLAG_AT[reason] });
    });
  }
  const blocked = await blockedSet(store, now);
  out.forEach(function (f) { f.blocked = f.who.indexOf("dev:") === 0 && !!blocked[f.who.slice(4)]; });
  return out.sort(function (a, b) { return b.count - a.count; });
}

async function deviceInfo(store, deviceId, now) {
  const rec = await store.hgetall("bobotv:ops:dev:" + deviceId);
  const info = await store.get("bobotv:blocked:info:" + deviceId);
  const appeal = await store.get("bobotv:appeal:" + deviceId);
  return {
    deviceId: deviceId,
    enrolled: !!(await store.get("bobotv:device:" + deviceId)),
    activity: rec,
    blocked: await isBlocked(store, deviceId, now) ? (info ? JSON.parse(info) : {}) : null,
    appeal: appeal ? JSON.parse(appeal) : null
  };
}

async function devices(store, now) {
  const keys = await store.keys("bobotv:ops:dev:*");
  const blocked = await blockedSet(store, now);
  const out = [];
  for (const k of keys) {
    const id = k.slice("bobotv:ops:dev:".length);
    const r = await store.hgetall(k);
    out.push({
      deviceId: id, kind: r.kind || id.slice(0, id.indexOf("-")), family: r.family || "",
      firstSeen: r.firstSeen || "", lastSeen: r.lastSeen || "",
      requests: Number(r.requests) || 0, errors: Number(r.errors) || 0, appErrors: Number(r.appErrors) || 0,
      blocked: !!blocked[id]
    });
  }
  return out.sort(function (a, b) { return a.lastSeen < b.lastSeen ? 1 : -1; });
}

// ---- sent reports ("Send report" / "Send feedback") -----------------------------
// A parent or child presses one button; the app sends what it knows about the
// failure. Fields are fixed: anything else in the body is dropped, so a report
// never holds watch history or favorites. Kept 30 days, 5 per device per day.
// bobotv:diag:<at>:<rand>   JSON report, 30 days
// bobotv:diag:n:<deviceId>:<day>   reports today (limit 5)
const DIAG_TTL_S = 30 * 86400;
const DIAGS_PER_DAY = 5;
const DIAG_KINDS = { playback: true, feedback: true };
const DIAG_TEXT = {
  reason: 40, stage: 20, videoId: 20, title: 200, channelId: 40, channelName: 100,
  screen: 20, platform: 10, version: 20, userAgent: 300, viewport: 20, screenSize: 20,
  connection: 20, note: 500, lastState: 10
};
const DIAG_NUM = { elapsedMs: 600000, positionSeconds: 86400 * 2, dpr: 10, attempts: 100 };
const MAX_RECENT = 20;

function cleanDiag(body) {
  const b = body && typeof body === "object" ? body : {};
  const out = { kind: DIAG_KINDS[b.kind] ? b.kind : "feedback" };
  Object.keys(DIAG_TEXT).forEach(function (k) {
    const v = cleanText(typeof b[k] === "number" ? String(b[k]) : b[k], DIAG_TEXT[k]);
    if (v) out[k] = v;
  });
  Object.keys(DIAG_NUM).forEach(function (k) {
    const v = Number(b[k]);
    if (Number.isFinite(v) && v >= 0) out[k] = Math.min(Math.round(v * 100) / 100, DIAG_NUM[k]);
  });
  if (typeof b.online === "boolean") out.online = b.online;
  if (Array.isArray(b.recent)) {
    out.recent = b.recent.slice(-MAX_RECENT).map(function (r) {
      r = r && typeof r === "object" ? r : {};
      return { at: cleanText(r.at, 30), type: cleanText(r.type, 40), screen: cleanText(r.screen, 20) };
    }).filter(function (r) { return r.type; });
  }
  return out;
}

async function saveDiag(store, deviceId, body, now) {
  const d = day(now);
  const countKey = "bobotv:diag:n:" + deviceId + ":" + d;
  const n = await store.incr(countKey);
  if (n === 1) await store.expire(countKey, 2 * 86400);
  if (n > DIAGS_PER_DAY) return { status: 429, body: { error: "rate_limited" } };
  const at = new Date(now).toISOString();
  const id = at.replace(/[^0-9]/g, "").slice(0, 14) + "-" + Math.random().toString(16).slice(2, 8);
  const rec = Object.assign({ id: id, at: at, deviceId: deviceId, kind: deviceId.slice(0, deviceId.indexOf("-")) }, { report: cleanDiag(body) });
  await store.setEx("bobotv:diag:" + id, JSON.stringify(rec), DIAG_TTL_S);
  return { status: 200, body: { ok: true, id: id } };
}

async function listDiags(store, limit) {
  const keys = (await store.keys("bobotv:diag:*")).filter(function (k) { return k.indexOf("bobotv:diag:n:") !== 0; });
  keys.sort().reverse();
  const out = [];
  for (const k of keys.slice(0, Math.max(1, Math.min(200, Number(limit) || 50)))) {
    const raw = await store.get(k);
    if (!raw) continue;
    try { out.push(JSON.parse(raw)); } catch (e) { /* skip a broken record */ }
  }
  return out;
}

module.exports = {
  FLAG_AT, REPORTS_PER_DAY, cleanText, IP_BLOCK_S, DEVICE_TTL_S, MAX_APPEAL,
  isBlocked, ipBlocked, block, unblock, forgetCache,
  fileAppeal, appealStatus, listAppeals,
  record, withOps, appError,
  stats, errors, flagged, deviceInfo, devices,
  DIAG_TTL_S, DIAGS_PER_DAY, cleanDiag, saveDiag, listDiags
};
