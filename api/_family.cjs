// Families of devices (CommonJS). Pure logic over an injected store, so tests
// run against an in-memory store with the same methods as api/_kv.cjs store.
//
// Redis keys:
//   bobotv:family:<familyId>   {v, key: wrapped family key, data: ciphertext}
//                              data = {added, hidden, blockedVideos, limits, devices}
//   bobotv:device:<deviceId>   {familyId, key: device key encrypted under the
//                              master key, data: ciphertext of the device's own
//                              favorites, progress and usage under the family key}
//   bobotv:pair:<code>         familyId, expires after 10 minutes, used once
//   bobotv:subs:<channelId>    set of familyIds that follow the channel
//   bobotv:subscribed          set of channelIds with at least one follower
//   bobotv:videos:<channelId>  shared video cache (one copy for all families)
//   bobotv:lock:crawl:<id>     short lock so two families never crawl at once
const c = require("./_crypto.cjs");
const ops = require("./_ops.cjs");
const kw = require("./_keywords.cjs");
const kid = require("./_kid.cjs");
const { cleanState, visibleCount, lookup, MAX_CHANNELS, MAX_BLOCKED, MAX_SAVED } = require("./_state.cjs");

const MAX_DEVICES = 5;
const PAIR_TTL_S = 10 * 60;
const ADMIN_PAIR_TTL_S = 60 * 60;
const FRESH_MS = 24 * 60 * 60 * 1000;
const UNFOLLOWED_TTL_S = 7 * 24 * 60 * 60;
const CRAWL_LOCK_S = 120;
const JOIN_FAILS_PER_MIN = 20;
const CREATES_PER_DAY = 200;
// Per-IP limits on top of the global ones. The IP arrives as a short SHA-256
// hash (api/_ratelimit.cjs hashIp), never raw. If the store fails, the IP check
// lets the request through; the global caps above still apply.
const CREATES_PER_IP_PER_DAY = 3;
const JOIN_FAILS_PER_IP = 10;
const JOIN_FAIL_WINDOW_S = 10 * 60;

const DEVICE_ID = /^(tv|and|atv|web)-[0-9a-f]{40}$/;
const DEVICE_KEY = /^[0-9a-f]{64}$/;
const FAMILY_ID = /^[0-9a-f]{32}$/;
const CHANNEL_ID = /^UC[0-9A-Za-z_-]{20,24}$/;

class HttpError extends Error {
  constructor(status, code, extra) { super(code); this.status = status; this.code = code; this.extra = extra || null; }
}

function familyKeyName(id) { return "bobotv:family:" + id; }
function deviceKeyName(id) { return "bobotv:device:" + id; }

function cleanName(name, fallback) {
  const s = typeof name === "string" ? name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40) : "";
  return s || fallback;
}
function kindOf(deviceId) { return deviceId.slice(0, deviceId.indexOf("-")); }
function defaultName(kind) {
  return kind === "tv" ? "TV" : kind === "and" ? "Android phone" : kind === "atv" ? "Android TV" : "Browser";
}

function emptyData() { return { added: [], hidden: [], blockedVideos: [], limits: null, devices: [] }; }

// ---- family records ----------------------------------------------------------
async function loadFamily(store, familyId) {
  const raw = await store.get(familyKeyName(familyId));
  if (!raw) return null;
  const rec = JSON.parse(raw);
  const key = c.unwrapKey(rec.key);
  const data = JSON.parse(c.decrypt(key, rec.data));
  return { id: familyId, key: key, wrapped: rec.key, data: data };
}

async function saveFamily(store, fam) {
  await store.set(familyKeyName(fam.id), JSON.stringify({
    v: 1, key: fam.wrapped, data: c.encrypt(fam.key, JSON.stringify(fam.data))
  }));
}

async function newFamily(store, data) {
  const key = c.randomKey();
  const fam = { id: c.randomId(16), key: key, wrapped: c.wrapKey(key), data: data };
  await saveFamily(store, fam);
  return fam;
}

// ---- followers and the shared cache -----------------------------------------
// The channels a family follows: added and not hidden. Hidden channels never
// reach the feed, so the crawl skips them.
function channelIds(state) {
  const out = [];
  const seen = Object.create(null);
  const hidden = lookup(state && state.hidden);
  ((state && state.added) || []).forEach(function (ch) {
    if (ch && ch.id && !seen[ch.id] && !hidden[ch.id]) { seen[ch.id] = true; out.push(ch.id); }
  });
  return out;
}

async function follow(store, familyId, channelId) {
  await store.sadd("bobotv:subs:" + channelId, familyId);
  await store.sadd("bobotv:subscribed", channelId);
  await store.persist("bobotv:videos:" + channelId); // a follower is back: keep the cache
}

async function unfollow(store, familyId, channelId) {
  await store.srem("bobotv:subs:" + channelId, familyId);
  if (await store.scard("bobotv:subs:" + channelId) === 0) {
    await store.srem("bobotv:subscribed", channelId);
    // Keep the cache for a week: a family that adds it back needs no new crawl.
    await store.expire("bobotv:videos:" + channelId, UNFOLLOWED_TTL_S);
  }
}

async function updateFollows(store, familyId, before, after) {
  const a = channelIds(before);
  const b = channelIds(after);
  const inA = lookup(a);
  const inB = lookup(b);
  for (const id of b) if (!inA[id]) await follow(store, familyId, id);
  for (const id of a) if (!inB[id]) await unfollow(store, familyId, id);
}

async function cacheAgeMs(store, channelId, now) {
  const raw = await store.get("bobotv:videos:" + channelId);
  if (!raw) return Infinity;
  try {
    const t = Date.parse(JSON.parse(raw).crawledAt);
    return Number.isFinite(t) ? now - t : Infinity;
  } catch (e) { return Infinity; }
}

// Makes sure the shared cache holds a channel. A cache under 24 hours old is
// reused with no YouTube call. A lock keeps two families from crawling the
// same channel at the same time.
async function ensureChannelCache(store, channelId, crawlFn, now) {
  if (await cacheAgeMs(store, channelId, now) < FRESH_MS) return { cached: true };
  const lock = "bobotv:lock:crawl:" + channelId;
  if (!(await store.setNX(lock, String(now), CRAWL_LOCK_S))) return { busy: true };
  try {
    const data = await crawlFn(channelId);
    await store.set("bobotv:videos:" + channelId, JSON.stringify(data));
    return { crawled: true, count: (data.videos || []).length };
  } finally {
    await store.del(lock);
  }
}

// ---- signed requests ----------------------------------------------------------
function header(req, name) {
  const h = (req && req.headers) || {};
  return h[name] || h[name.toLowerCase()] || "";
}

function bodyText(req) {
  const b = req && req.body;
  if (b === undefined || b === null) return "";
  return typeof b === "string" ? b : JSON.stringify(b);
}

// Returns {deviceId, familyId, device} for a valid signature, else throws 401.
// A blocked device gets 403 "blocked" after its signature checks out, so only
// the real device learns that it is blocked. opts.allowBlocked lets a blocked
// device through (to ask for a review).
async function authenticate(store, req, now, opts) {
  const deviceId = header(req, "x-bobo-device");
  const time = header(req, "x-bobo-time");
  const sig = header(req, "x-bobo-sig");
  if (!DEVICE_ID.test(deviceId) || !time || !sig) throw new HttpError(401, "unsigned");
  if (!c.freshTime(time, now)) throw new HttpError(401, "stale", { serverTime: now });
  const raw = await store.get(deviceKeyName(deviceId));
  if (!raw) throw new HttpError(401, "unknown_device");
  const device = JSON.parse(raw);
  const keyHex = c.decrypt(c.masterKey(), device.key);
  const expected = c.sign(keyHex, req.method, req.url, time, bodyText(req));
  if (!c.sameHex(expected, sig)) throw new HttpError(401, "bad_signature");
  if (req.boboOps) { req.boboOps.deviceId = deviceId; req.boboOps.familyId = device.familyId; }
  const blocked = await ops.isBlocked(store, deviceId, now);
  if (blocked && !(opts && opts.allowBlocked)) {
    throw new HttpError(403, "blocked", { review: await ops.appealStatus(store, deviceId) });
  }
  return { deviceId: deviceId, familyId: device.familyId, device: device, blocked: blocked };
}

function checkEnrollment(body) {
  if (!body || !DEVICE_ID.test(body.deviceId || "") || !DEVICE_KEY.test(body.deviceKey || "")) {
    throw new HttpError(400, "bad_device");
  }
}

// A blocked device, or any device on the IP a blocked device last used (for
// 7 days), cannot start or join a family.
async function checkNotBlocked(store, body, now, ipHash) {
  if (await ops.isBlocked(store, body.deviceId, now, { fresh: true }) || await ops.ipBlocked(store, ipHash)) {
    throw new HttpError(403, "blocked", { review: await ops.appealStatus(store, body.deviceId) });
  }
}

async function registerDevice(store, fam, body, now) {
  const kind = kindOf(body.deviceId);
  const name = cleanName(body.name, defaultName(kind));
  fam.data.devices = (fam.data.devices || []).filter(function (d) { return d.id !== body.deviceId; });
  fam.data.devices.push({ id: body.deviceId, name: name, kind: kind, joinedAt: new Date(now).toISOString() });
  await store.set(deviceKeyName(body.deviceId), JSON.stringify({
    familyId: fam.id, key: c.encrypt(c.masterKey(), body.deviceKey), data: ""
  }));
}

// A device that is already in a family leaves it before it joins another.
async function leaveCurrentFamily(store, deviceId) {
  const raw = await store.get(deviceKeyName(deviceId));
  if (!raw) return;
  const old = JSON.parse(raw);
  const fam = await loadFamily(store, old.familyId);
  if (!fam) return;
  fam.data.devices = (fam.data.devices || []).filter(function (d) { return d.id !== deviceId; });
  await saveFamily(store, fam);
}

function publicState(fam, deviceId) {
  const d = fam.data;
  return {
    familyId: fam.id,
    deviceId: deviceId,
    added: d.added || [], hidden: d.hidden || [], blockedVideos: d.blockedVideos || [],
    limits: d.limits || null,
    keywords: kw.familyKeywords(d),
    devices: (d.devices || []).map(function (x) {
      return { id: x.id, name: x.name, kind: x.kind, joinedAt: x.joinedAt, self: x.id === deviceId };
    }),
    maxDevices: MAX_DEVICES
  };
}

async function ipCount(store, key, ttl, bump) {
  try {
    if (!bump) return Number(await store.get(key) || 0);
    const n = await store.incr(key);
    if (n === 1) await store.expire(key, ttl);
    return n;
  } catch (e) {
    return 0; // fail open
  }
}
function joinFailKey(ipHash, now) {
  return "bobotv:rl:joinfail:ip:" + ipHash + ":" + Math.floor(now / (JOIN_FAIL_WINDOW_S * 1000));
}

// ---- actions -------------------------------------------------------------------
async function createFamily(store, body, now, ipHash) {
  checkEnrollment(body);
  await checkNotBlocked(store, body, now, ipHash);
  if (await store.get(deviceKeyName(body.deviceId))) throw new HttpError(409, "already_enrolled");
  const today = new Date(now).toISOString().slice(0, 10);
  if (ipHash) {
    const mine = await ipCount(store, "bobotv:rl:create:ip:" + ipHash + ":" + today, 2 * 86400, true);
    if (mine > CREATES_PER_IP_PER_DAY) throw new HttpError(429, "too_many_families");
  }
  const day = "bobotv:rl:create:" + today;
  const n = await store.incr(day);
  if (n === 1) await store.expire(day, 2 * 86400);
  if (n > CREATES_PER_DAY) throw new HttpError(429, "too_many_families");
  const fam = await newFamily(store, emptyData());
  await registerDevice(store, fam, body, now);
  await saveFamily(store, fam);
  return publicState(fam, body.deviceId);
}

async function joinFamily(store, body, now, ipHash) {
  checkEnrollment(body);
  await checkNotBlocked(store, body, now, ipHash);
  const code = String(body.code || "");
  // Count the try before the code lookup, so tries sent at the same moment
  // cannot all pass the check. A successful join gives its count back, so the
  // limits apply to wrong codes only.
  const ipKey = ipHash ? joinFailKey(ipHash, now) : null;
  if (ipKey && await ipCount(store, ipKey, JOIN_FAIL_WINDOW_S + 60, true) > JOIN_FAILS_PER_IP) {
    throw new HttpError(429, "too_many_attempts");
  }
  const minute = "bobotv:rl:joinfail:" + Math.floor(now / 60000);
  const tries = await store.incr(minute);
  if (tries === 1) await store.expire(minute, 120);
  if (tries > JOIN_FAILS_PER_MIN) throw new HttpError(429, "too_many_attempts");
  const familyId = /^[0-9]{6}$/.test(code) ? await store.get("bobotv:pair:" + code) : null;
  if (!familyId) throw new HttpError(404, "bad_code");
  const fam = await loadFamily(store, familyId);
  if (!fam) throw new HttpError(404, "bad_code");
  // An enrolled device ID may join again only with its own key. Otherwise
  // anyone who learned the ID could pull the device out of its family.
  const enrolled = await store.get(deviceKeyName(body.deviceId));
  if (enrolled) {
    let same = false;
    try { same = c.sameHex(c.decrypt(c.masterKey(), JSON.parse(enrolled).key), body.deviceKey); } catch (e) { same = false; }
    if (!same) throw new HttpError(409, "device_taken");
  }
  const members = (fam.data.devices || []).filter(function (d) { return d.id !== body.deviceId; });
  if (members.length >= MAX_DEVICES) throw new HttpError(409, "family_full", { maxDevices: MAX_DEVICES });
  await store.del("bobotv:pair:" + code); // single use
  await leaveCurrentFamily(store, body.deviceId);
  const fresh = await loadFamily(store, familyId); // reload: leaving may have saved it
  await registerDevice(store, fresh, body, now);
  await saveFamily(store, fresh);
  try { await store.decr(minute); if (ipKey) await store.decr(ipKey); } catch (e) { /* the window expires anyway */ }
  return publicState(fresh, body.deviceId);
}

async function issueCode(store, familyId, ttl) {
  for (let i = 0; i < 10; i++) {
    const code = c.joinCode();
    if (await store.setNX("bobotv:pair:" + code, familyId, ttl)) return { code: code, expiresInSec: ttl };
  }
  throw new HttpError(503, "no_code");
}

async function familyFor(store, auth) {
  const fam = await loadFamily(store, auth.familyId);
  if (!fam) throw new HttpError(401, "unknown_device");
  if (!(fam.data.devices || []).some(function (d) { return d.id === auth.deviceId; })) {
    throw new HttpError(401, "unknown_device");
  }
  return fam;
}

// One save per family at a time. Two saves that overlap could each compute
// follows from a stale list and leave removed channels followed.
const SAVE_LOCK_S = 15;

// opts.kidCheck: test hook for the YouTube kid check (api/_kid.cjs).
// Kid check limits on save: new channels per save (one YouTube batch), and
// uncached channel checks per family per UTC day (each about 3 quota units).
const MAX_NEW_PER_SAVE = kid.BATCH;
const KID_CHECKS_PER_DAY = 100;
// All families together: about 3,000 of the 10,000 daily units, so the
// daily crawl and search keep their share.
const KID_CHECKS_GLOBAL_PER_DAY = 1000;

function newChannelIds(fam, next) {
  const had = Object.create(null);
  (fam.data.added || []).forEach(function (ch) { if (ch && ch.id) had[ch.id] = true; });
  return next.added.filter(function (ch) { return !had[ch.id]; }).map(function (ch) { return ch.id; });
}

function checkListLimits(before, next) {
  // A family already over a limit may still save, but never grow past it.
  const visible = visibleCount(next);
  if (visible > MAX_CHANNELS && visible > visibleCount(before)) {
    throw new HttpError(409, "channel_limit", { maxChannels: MAX_CHANNELS });
  }
  if (next.added.length > MAX_SAVED || next.hidden.length > MAX_BLOCKED || next.blockedVideos.length > MAX_BLOCKED) {
    throw new HttpError(409, "list_limit", { maxBlocked: MAX_BLOCKED });
  }
}

// Kid check (user rule, 2026-12-23): a channel the family did not follow
// before must pass. Channels already followed stay, even if they fail.
async function kidCheckNew(store, fam, ids, opts) {
  if (!ids.length) return;
  if (ids.length > MAX_NEW_PER_SAVE) throw new HttpError(409, "too_many_new", { max: MAX_NEW_PER_SAVE });
  const cost = await kid.uncachedCount(store, ids);
  if (cost) {
    const day = new Date().toISOString().slice(0, 10);
    const key = "bobotv:kidq:" + fam.id + ":" + day;
    const global = "bobotv:kidq:global:" + day;
    // Reserve first, then decide on the returned totals (atomic INCR), so
    // parallel saves cannot pass together. A refused save keeps its
    // reservation (fails closed). KV down: fail open, like /api/search.
    // The family counter comes first: a family over its own cap never adds
    // to the shared global counter, so it cannot use up the others' share.
    let famN = 0;
    for (let i = 0; i < cost; i++) famN = await store.incr(key).catch(function () { return 0; });
    await store.expire(key, 2 * 86400).catch(function () {});
    if (famN > KID_CHECKS_PER_DAY) throw new HttpError(429, "rate_limited", { retryAfterSec: 3600 });
    let allN = 0;
    for (let j = 0; j < cost; j++) allN = await store.incr(global).catch(function () { return 0; });
    await store.expire(global, 2 * 86400).catch(function () {});
    if (allN > KID_CHECKS_GLOBAL_PER_DAY) throw new HttpError(429, "rate_limited", { retryAfterSec: 3600 });
  }
  let verdicts;
  try { verdicts = await kid.kidVerdicts(store, ids, opts && opts.kidCheck, Date.now()); }
  catch (e) { throw new HttpError(503, "kid_check_unavailable"); }
  const refused = ids.filter(function (id) { return !(verdicts[id] && verdicts[id].ok); });
  if (refused.length) throw new HttpError(400, "not_for_kids", { channels: refused });
}

async function saveState(store, famIn, body, auth, opts) {
  const next = cleanState(body);
  if (!next) throw new HttpError(400, "bad_body");
  // Run the limits and the kid check (the slow YouTube part) before the lock,
  // so the lock never expires during a YouTube call. Under the lock the check
  // runs again on the re-read family; it then reads only cached verdicts.
  checkListLimits({ added: famIn.data.added, hidden: famIn.data.hidden }, next);
  await kidCheckNew(store, famIn, newChannelIds(famIn, next), opts);
  const lock = "bobotv:lock:save:" + famIn.id;
  const token = c.randomId(8);
  if (!(await store.setNX(lock, token, SAVE_LOCK_S))) throw new HttpError(409, "busy");
  try {
    // Re-read the family and re-check membership under the lock, so a device
    // removed a moment ago cannot finish one more save.
    const fam = auth ? await familyFor(store, auth) : await loadFamily(store, famIn.id);
    if (!fam || fam.id !== famIn.id) throw new HttpError(401, "unknown_device");
    return await saveLocked(store, fam, next, opts || {}, lock, token);
  } finally {
    // Release only our own lock: if it expired and another save took it, keep theirs.
    if (await store.get(lock) === token) await store.del(lock);
  }
}

async function saveLocked(store, fam, next, opts, lock, token) {
  const before = { added: fam.data.added, hidden: fam.data.hidden };
  checkListLimits(before, next);
  await kidCheckNew(store, fam, newChannelIds(fam, next), opts);
  // Write only while this save still holds the lock.
  if (lock && (await store.get(lock)) !== token) throw new HttpError(409, "busy");
  fam.data.added = next.added;
  fam.data.hidden = next.hidden;
  fam.data.blockedVideos = next.blockedVideos;
  fam.data.limits = next.limits;
  if (next.keywords !== undefined) fam.data.keywords = next.keywords;
  await saveFamily(store, fam);
  await updateFollows(store, fam.id, before, next);
  return { ok: true };
}

async function removeDevice(store, fam, deviceId) {
  if (!(fam.data.devices || []).some(function (d) { return d.id === deviceId; })) throw new HttpError(404, "no_device");
  fam.data.devices = fam.data.devices.filter(function (d) { return d.id !== deviceId; });
  await saveFamily(store, fam);
  await store.del(deviceKeyName(deviceId)); // its key stops working at once
  return { ok: true };
}

async function renameDevice(store, fam, deviceId, name) {
  const d = (fam.data.devices || []).filter(function (x) { return x.id === deviceId; })[0];
  if (!d) throw new HttpError(404, "no_device");
  d.name = cleanName(name, d.name);
  await saveFamily(store, fam);
  return { ok: true };
}

// ---- per-device data: favorites, progress, today's minutes ---------------------
function cleanDeviceData(body) {
  const b = body && typeof body === "object" ? body : {};
  return {
    saved: Array.isArray(b.saved) ? b.saved.slice(0, 50) : [],
    progress: Array.isArray(b.progress) ? b.progress.slice(0, 30) : [],
    usage: b.usage && typeof b.usage === "object" ? {
      date: typeof b.usage.date === "string" ? b.usage.date.slice(0, 10) : "",
      usedMin: Number(b.usage.usedMin) || 0,
      grantedMin: Number(b.usage.grantedMin) || 0
    } : null,
    updatedAt: typeof b.updatedAt === "number" ? b.updatedAt : 0
  };
}

async function readDeviceData(store, fam, auth) {
  const rec = auth.device;
  if (!rec.data) return cleanDeviceData({});
  return JSON.parse(c.decrypt(fam.key, rec.data));
}

async function writeDeviceData(store, fam, auth, body) {
  const data = cleanDeviceData(body);
  const text = JSON.stringify(data);
  if (text.length > 200000) throw new HttpError(413, "too_large");
  const rec = Object.assign({}, auth.device, { data: c.encrypt(fam.key, text) });
  await store.set(deviceKeyName(auth.deviceId), JSON.stringify(rec));
  return { ok: true };
}

// ---- moving the single old household into a family ----------------------------
async function migrateHousehold(store, now) {
  let familyId = await store.get("bobotv:migrated");
  if (!familyId || !(await store.get(familyKeyName(familyId)))) {
    const raw = await store.get("bobotv:channels");
    const old = cleanState(raw ? JSON.parse(raw) : {}) || emptyData();
    const data = Object.assign(emptyData(), old, { devices: [] });
    const fam = await newFamily(store, data);
    await updateFollows(store, fam.id, { added: [] }, data);
    await store.set("bobotv:migrated", fam.id);
    familyId = fam.id;
  }
  const code = await issueCode(store, familyId, ADMIN_PAIR_TTL_S);
  return { familyId: familyId, code: code.code, expiresInSec: code.expiresInSec };
}

async function familySummary(store, familyId) {
  const fam = await loadFamily(store, familyId);
  if (!fam) throw new HttpError(404, "no_family");
  const d = fam.data;
  return {
    familyId: familyId,
    channels: (d.added || []).length,
    hidden: (d.hidden || []).length,
    blockedVideos: (d.blockedVideos || []).length,
    limits: d.limits,
    devices: (d.devices || []).map(function (x) { return { name: x.name, kind: x.kind, joinedAt: x.joinedAt }; })
  };
}

module.exports = {
  MAX_DEVICES, CREATES_PER_IP_PER_DAY, DEVICE_KEY, JOIN_FAILS_PER_IP, FRESH_MS, UNFOLLOWED_TTL_S, HttpError, DEVICE_ID, FAMILY_ID, CHANNEL_ID,
  loadFamily, saveFamily, authenticate, createFamily, joinFamily, issueCode, familyFor,
  saveState, removeDevice, renameDevice, readDeviceData, writeDeviceData, publicState,
  ensureChannelCache, updateFollows, migrateHousehold, familySummary, PAIR_TTL_S
};
