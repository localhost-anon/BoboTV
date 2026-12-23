// GET /api/search?q= (signed) — channel search proxy; the key stays server-side.
// GET /api/search?channel=<UC id> (signed) — kid check for one channel.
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
const kid = require("./_kid.cjs");

const CACHE_TTL_S = 24 * 60 * 60;

// search2: results after the kid check, {channels, hidden}. Old bobotv:search:
// entries (before the check) are never read again and expire within a day.
function cacheKey(q) { return "bobotv:search2:" + c.sha256hex(q.trim().toLowerCase()).slice(0, 32); }

function createHandler(deps) {
  deps = deps || {};
  const store = deps.store || kv.store;
  const checkLimit = deps.checkLimit || rl.checkSearchLimit;
  const search = deps.search || yt.searchChannelsYT;
  const now = deps.now || function () { return Date.now(); };
  const kidCheck = deps.kidCheck; // test hook; default is the YouTube check
  const authenticate = deps.authenticate || function (req) { return fam.authenticate(store, req, now()); };
  return ops.withOps("search", async function handler(req, res) {
    if (req.method !== "GET") { res.status(405).json({ error: "method not allowed" }); return; }
    try {
      await authenticate(req);
      // ?channel=<UC id>: kid check for one channel before a parent adds it
      // (suggested tile or "Add Custom"). The save checks again on the server.
      const one = (req.query && req.query.channel) ? String(req.query.channel) : "";
      if (one) {
        if (!fam.CHANNEL_ID.test(one)) { res.status(400).json({ error: "bad_channel" }); return; }
        const lim = await checkLimit(req);
        if (!lim.allowed) {
          res.setHeader("Retry-After", String(lim.retryAfterSec || 60));
          res.status(429).json({ error: "rate_limited", scope: lim.scope, retryAfterSec: lim.retryAfterSec });
          return;
        }
        let v;
        try { v = (await kid.kidVerdicts(store, [one], kidCheck, now()))[one]; }
        catch (e) { res.status(503).json({ error: "kid_check_unavailable" }); return; }
        res.status(200).json({ channel: one, ok: !!(v && v.ok), madeForKids: !!(v && v.madeForKids), share: (v && v.share) || 0 });
        return;
      }
      const q = (req.query && req.query.q) ? String(req.query.q).slice(0, 100) : "";
      if (!q.trim()) { res.status(200).json({ channels: [] }); return; }
      const hit = await store.get(cacheKey(q)).catch(function () { return null; });
      if (hit) { res.status(200).json(Object.assign(JSON.parse(hit), { cached: true })); return; }
      const verdict = await checkLimit(req);
      if (!verdict.allowed) {
        res.setHeader("Retry-After", String(verdict.retryAfterSec || 60));
        res.status(429).json({ error: "rate_limited", scope: verdict.scope, retryAfterSec: verdict.retryAfterSec });
        return;
      }
      const found = await search(q);
      // Kid check (user rule, 2026-12-23): only channels that pass are shown.
      // If the check cannot run, show nothing rather than unchecked channels.
      let verdicts;
      try { verdicts = await kid.kidVerdicts(store, found.map(function (ch) { return ch.id; }), kidCheck, now()); }
      catch (e) { res.status(503).json({ error: "kid_check_unavailable" }); return; }
      const channels = found.filter(function (ch) { return verdicts[ch.id] && verdicts[ch.id].ok; });
      const out = { channels: channels, hidden: found.length - channels.length };
      await store.setEx(cacheKey(q), JSON.stringify(out), CACHE_TTL_S).catch(function () {});
      res.status(200).json(out);
    } catch (e) {
      if (e instanceof fam.HttpError) { res.status(e.status).json(Object.assign({ error: e.code }, e.extra || {})); return; }
      res.status(500).json({ error: "server_error" });
    }
  }, { store: store, now: now });
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
