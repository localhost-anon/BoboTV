// GET /api/search?q= (signed) — channel search proxy; the key stays server-side.
// Results are cached for 24 hours under a hash of the query and shared by all
// families, so a repeated search costs no YouTube quota and no rate-limit slot.
// New searches are rate limited (api/_ratelimit.cjs): 20 per 10 min per IP and
// 60 per UTC day in total. Over the limit → 429 with Retry-After.
const kv = require("./_kv.cjs");
const yt = require("./_youtube.cjs");
const rl = require("./_ratelimit.cjs");
const fam = require("./_family.cjs");
const ops = require("./_ops.cjs");
const c = require("./_crypto.cjs");

const CACHE_TTL_S = 24 * 60 * 60;

function cacheKey(q) { return "bobotv:search:" + c.sha256hex(q.trim().toLowerCase()).slice(0, 32); }

function createHandler(deps) {
  deps = deps || {};
  const store = deps.store || kv.store;
  const checkLimit = deps.checkLimit || rl.checkSearchLimit;
  const search = deps.search || yt.searchChannelsYT;
  const now = deps.now || function () { return Date.now(); };
  const authenticate = deps.authenticate || function (req) { return fam.authenticate(store, req, now()); };
  return ops.withOps("search", async function handler(req, res) {
    if (req.method !== "GET") { res.status(405).json({ error: "method not allowed" }); return; }
    try {
      await authenticate(req);
      const q = (req.query && req.query.q) ? String(req.query.q).slice(0, 100) : "";
      if (!q.trim()) { res.status(200).json({ channels: [] }); return; }
      const hit = await store.get(cacheKey(q)).catch(function () { return null; });
      if (hit) { res.status(200).json({ channels: JSON.parse(hit), cached: true }); return; }
      const verdict = await checkLimit(req);
      if (!verdict.allowed) {
        res.setHeader("Retry-After", String(verdict.retryAfterSec || 60));
        res.status(429).json({ error: "rate_limited", scope: verdict.scope, retryAfterSec: verdict.retryAfterSec });
        return;
      }
      const channels = await search(q);
      await store.setEx(cacheKey(q), JSON.stringify(channels), CACHE_TTL_S).catch(function () {});
      res.status(200).json({ channels: channels });
    } catch (e) {
      if (e instanceof fam.HttpError) { res.status(e.status).json(Object.assign({ error: e.code }, e.extra || {})); return; }
      res.status(500).json({ error: "server_error" });
    }
  }, { store: store, now: now });
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
