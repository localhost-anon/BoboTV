// GET /api/feed (signed) — the family's channels, read from the shared video
// cache and grouped per channel. Hidden channels are left out.
const kv = require("./_kv.cjs");
const fam = require("./_family.cjs");
const ops = require("./_ops.cjs");

function createHandler(deps) {
  deps = deps || {};
  const store = deps.store || kv.store;
  const now = deps.now || function () { return Date.now(); };
  return ops.withOps("feed", async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") { res.status(405).json({ error: "method not allowed" }); return; }
    try {
      const auth = await fam.authenticate(store, req, now());
      const family = await fam.familyFor(store, auth);
      const hidden = {};
      (family.data.hidden || []).forEach(function (h) { hidden[h] = true; });
      const pools = [];
      let languageBlocked = [];
      const added = family.data.added || [];
      for (let i = 0; i < added.length; i++) {
        const ch = added[i];
        if (!ch || !ch.id || hidden[ch.id]) continue;
        const raw = await store.get("bobotv:videos:" + ch.id);
        if (!raw) continue; // not crawled yet
        try {
          const data = JSON.parse(raw);
          if (Array.isArray(data.languageBlocked)) languageBlocked = languageBlocked.concat(data.languageBlocked);
          if (data.videos && data.videos.length) {
            pools.push({ channelId: ch.id, channelName: data.channelName || ch.name, videos: data.videos });
          }
        } catch (e) { /* skip a damaged entry */ }
      }
      // languageBlocked = ids the crawl removed for their language; the client
      // hides them in Favorites and Continue watching.
      res.status(200).json({ pools: pools, languageBlocked: languageBlocked });
    } catch (e) {
      if (e instanceof fam.HttpError) { res.status(e.status).json(Object.assign({ error: e.code }, e.extra || {})); return; }
      res.status(500).json({ error: "server_error" });
    }
  }, { store: store, now: now });
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
