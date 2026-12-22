// Fixed-window rate limiter for the public /api/search proxy (CommonJS).
// Each search costs 100 of the 10,000 daily YouTube Data API units, so the
// limiter protects the daily crawl: a per-IP burst cap plus a global day cap.
// Counters live in Upstash KV under bobotv:rl:* with a TTL. The IP is stored
// as a truncated SHA-256 hash, never raw. At most 4 KV commands per request
// (INCR + first-hit EXPIRE, for the IP bucket and the global bucket).
const crypto = require("crypto");
const kvmod = require("./_kv.cjs");

const IP_LIMIT = 20;                 // requests per IP per window
const IP_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const GLOBAL_LIMIT = 60;             // searches per UTC day = 6,000 units; 4,000 left for crawls

function clientIp(req) {
  const h = (req && req.headers) || {};
  const xff = h["x-forwarded-for"];
  const first = xff ? String(xff).split(",")[0].trim() : "";
  if (first) return first;
  const real = h["x-real-ip"] ? String(h["x-real-ip"]).trim() : "";
  return real || "unknown";
}

function hashIp(ip) {
  return crypto.createHash("sha256").update(String(ip)).digest("hex").slice(0, 16);
}

function utcDay(now) { return new Date(now).toISOString().slice(0, 10); }

function secondsToNextUtcDay(now) {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now) / 1000));
}

// Resolves { allowed: true } | { allowed: true, degraded: true } (KV down, fail
// open) | { allowed: false, scope: "ip"|"global", retryAfterSec }.
async function checkSearchLimit(req, opts) {
  opts = opts || {};
  const kv = opts.kv || kvmod;
  const now = typeof opts.now === "number" ? opts.now : Date.now();
  const ipLimit = opts.ipLimit || IP_LIMIT;
  const globalLimit = opts.globalLimit || GLOBAL_LIMIT;
  const windowMs = opts.windowMs || IP_WINDOW_MS;

  const windowIdx = Math.floor(now / windowMs);
  const ipKey = "bobotv:rl:ip:" + hashIp(clientIp(req)) + ":" + windowIdx;
  const globalKey = "bobotv:rl:global:" + utcDay(now);

  try {
    const ipCount = await kv.kvIncr(ipKey);
    if (ipCount === 1) await kv.kvExpire(ipKey, Math.ceil(windowMs / 1000) + 60);
    if (ipCount > ipLimit) {
      return { allowed: false, scope: "ip", retryAfterSec: Math.max(1, Math.ceil(((windowIdx + 1) * windowMs - now) / 1000)) };
    }
    const globalCount = await kv.kvIncr(globalKey);
    if (globalCount === 1) await kv.kvExpire(globalKey, 2 * 86400);
    if (globalCount > globalLimit) {
      return { allowed: false, scope: "global", retryAfterSec: secondsToNextUtcDay(now) };
    }
    return { allowed: true };
  } catch (e) {
    // KV unreachable: never block a parent from searching because the counter
    // store is down. The YouTube quota is the backstop in that case.
    return { allowed: true, degraded: true };
  }
}

module.exports = { checkSearchLimit, clientIp, hashIp, IP_LIMIT, IP_WINDOW_MS, GLOBAL_LIMIT };
