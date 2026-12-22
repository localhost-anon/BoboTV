// /api/crawl — fill the shared per-channel video cache.
//   ?channel=<id>  signed by a device whose family follows the channel, or the
//                  cron secret. A cache under 24 hours old is reused: no
//                  YouTube call. A lock stops two families crawling at once.
//   ?all=1         cron secret only. Crawls every channel that at least one
//                  family follows (bobotv:subscribed), once each.
// Cron auth: `Authorization: Bearer <CRON_SECRET>` (Vercel sends it).
const kv = require("./_kv.cjs");
const yt = require("./_youtube.cjs");
const fam = require("./_family.cjs");
const ops = require("./_ops.cjs");
const c = require("./_crypto.cjs");

function cronAllowed(req) {
  const secret = process.env.CRON_SECRET || "";
  const h = req.headers || {};
  const auth = h["authorization"] || "";
  const given = auth.indexOf("Bearer ") === 0 ? auth.slice(7) : "";
  return secret.length > 0 && given.length > 0 && c.sameHex(c.sha256hex(given), c.sha256hex(secret));
}

function createHandler(deps) {
  deps = deps || {};
  const store = deps.store || kv.store;
  const crawl = deps.crawl || function (id) { return yt.crawlChannel(id); };
  const now = deps.now || function () { return Date.now(); };
  return ops.withOps("crawl", async function handler(req, res) {
    if (req.method !== "GET" && req.method !== "POST") { res.status(405).json({ error: "method not allowed" }); return; }
    try {
      const q = req.query || {};
      const cron = cronAllowed(req);
      if (q.channel) {
        const id = String(q.channel);
        if (!fam.CHANNEL_ID.test(id)) { res.status(400).json({ error: "bad_channel" }); return; }
        if (!cron) {
          const auth = await fam.authenticate(store, req, now());
          const family = await fam.familyFor(store, auth);
          const follows = (family.data.added || []).some(function (ch) { return ch && ch.id === id; });
          if (!follows) { res.status(403).json({ error: "not_followed" }); return; }
        }
        res.status(200).json(Object.assign({ ok: true, channel: id }, await fam.ensureChannelCache(store, id, crawl, now())));
        return;
      }
      if (!cron) { res.status(401).json({ error: "unauthorized" }); return; }
      if (q.all) {
        const ids = await store.smembers("bobotv:subscribed");
        const out = {};
        for (let i = 0; i < ids.length; i++) {
          if (!fam.CHANNEL_ID.test(ids[i])) { out[ids[i]] = "skipped"; continue; } // never send a bad id to YouTube
          try {
            const data = await crawl(ids[i]);
            await store.set("bobotv:videos:" + ids[i], JSON.stringify(data));
            out[ids[i]] = (data.videos || []).length;
          } catch (e) { out[ids[i]] = "err"; }
        }
        res.status(200).json({ ok: true, crawled: out });
        return;
      }
      res.status(400).json({ error: "specify ?channel=<id> or ?all=1" });
    } catch (e) {
      if (e instanceof fam.HttpError) { res.status(e.status).json(Object.assign({ error: e.code }, e.extra || {})); return; }
      res.status(500).json({ error: "server_error" });
    }
  }, { store: store, now: now });
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
