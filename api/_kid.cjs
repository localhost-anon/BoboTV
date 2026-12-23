// Kid-check verdicts per channel, cached so each channel costs YouTube quota
// at most once a week. A crawled channel already has a verdict in its video
// cache (bobotv:videos:<id>.kid), so it needs no extra call.
//   bobotv:kid:<channelId>   {ok, madeForKids, share, checked, at}, 7 days
const yt = require("./_youtube.cjs");

const KID_TTL_S = 7 * 86400;

// check(ids) -> Promise<{id: verdict}>; defaults to the YouTube check.
async function kidVerdicts(store, ids, check, now) {
  const run = check || function (list) { return yt.checkChannelsKid(list); };
  const out = {};
  const missing = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const hit = await store.get("bobotv:kid:" + id).catch(function () { return null; });
    if (hit) { try { out[id] = JSON.parse(hit); continue; } catch (e) { /* check again */ } }
    const cache = await store.get("bobotv:videos:" + id).catch(function () { return null; });
    if (cache) {
      try { const d = JSON.parse(cache); if (d && d.kid) { out[id] = d.kid; continue; } } catch (e) { /* check again */ }
    }
    missing.push(id);
  }
  if (missing.length) {
    const fresh = await run(missing); // throws when YouTube is not available
    for (let j = 0; j < missing.length; j++) {
      const id = missing[j];
      const v = fresh[id] || { ok: false, madeForKids: false, share: 0, checked: 0 };
      v.at = new Date(now).toISOString();
      out[id] = v;
      await store.setEx("bobotv:kid:" + id, JSON.stringify(v), KID_TTL_S).catch(function () {});
    }
  }
  return out;
}

module.exports = { KID_TTL_S, kidVerdicts };
