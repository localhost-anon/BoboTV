// GET /api/feed (signed) — the family's channels, read from the shared video
// cache and grouped per channel. Hidden channels are left out.
const kv = require("./_kv.cjs");
const fam = require("./_family.cjs");
const ops = require("./_ops.cjs");
const kw = require("./_keywords.cjs");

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
      // Family keywords (user rule, 2026-12-23): hide a video whose title,
      // description or tags hold a blocked word. A cache from before this rule
      // has no stored text, so its title is matched until the next crawl.
      const re = kw.compile(kw.familyKeywords(family.data));
      const keywordBlocked = [];
      const notForKids = [];
      const added = family.data.added || [];
      for (let i = 0; i < added.length; i++) {
        const ch = added[i];
        if (!ch || !ch.id || hidden[ch.id]) continue;
        const raw = await store.get("bobotv:videos:" + ch.id);
        if (!raw) continue; // not crawled yet
        try {
          const data = JSON.parse(raw);
          if (Array.isArray(data.languageBlocked)) languageBlocked = languageBlocked.concat(data.languageBlocked);
          if (data.kid && data.kid.ok === false) notForKids.push(ch.id);
          const videos = [];
          (data.videos || []).forEach(function (v) {
            if (kw.matches(re, v.text !== undefined ? v.text : v.title)) { keywordBlocked.push(v.id); return; }
            // text and madeForKids are server-only: never sent to a device.
            videos.push({ id: v.id, title: v.title, thumbnail: v.thumbnail, viewCount: v.viewCount, likeCount: v.likeCount,
              publishedAt: v.publishedAt, durationSeconds: v.durationSeconds });
          });
          if (videos.length) {
            pools.push({ channelId: ch.id, channelName: data.channelName || ch.name, videos: videos });
          }
        } catch (e) { /* skip a damaged entry */ }
      }
      // languageBlocked = ids the crawl removed for their language; the client
      // hides them in Favorites and Continue watching.
      res.status(200).json({ pools: pools, languageBlocked: languageBlocked, keywordBlocked: keywordBlocked, notForKids: notForKids });
    } catch (e) {
      if (e instanceof fam.HttpError) { res.status(e.status).json(Object.assign({ error: e.code }, e.extra || {})); return; }
      res.status(500).json({ error: "server_error" });
    }
  }, { store: store, now: now });
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
