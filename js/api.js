// Client feed source. The backend (/api/feed) returns per-channel pools of
// cached video metadata; the popularity layer ranks/interleaves them.
const FEED_ENDPOINT = "/api/feed";

export async function fetchFeed(opts) {
  var fetchFn = (opts && opts.fetchFn) || fetch;
  var throwOnError = !!(opts && opts.throwOnError);
  try {
    var res = await fetchFn(FEED_ENDPOINT);
    if (!res || !res.ok) { if (throwOnError) throw new Error("feed " + (res && res.status)); return []; }
    var json = await res.json();
    var pools = (json && json.pools) || [];
    // Ids the crawl removed for their language (see api/_youtube.cjs).
    if (opts && typeof opts.onLanguageBlocked === "function") {
      opts.onLanguageBlocked((json && Array.isArray(json.languageBlocked)) ? json.languageBlocked : []);
    }
    // Ids the family's keywords hide, and followed channels that fail the kid
    // check (see api/feed.js).
    if (opts && typeof opts.onLists === "function") {
      opts.onLists({
        keywordBlocked: (json && Array.isArray(json.keywordBlocked)) ? json.keywordBlocked : [],
        notForKids: (json && Array.isArray(json.notForKids)) ? json.notForKids : []
      });
    }
    // Return an array of per-channel video arrays (the shape buildFeed expects).
    // Carry pool-level channel metadata onto each video for downstream UI/state.
    return pools.map(function (p) {
      var channelId = p && p.channelId;
      var name = p && p.channelName;
      return ((p && p.videos) || []).filter(function (v) {
        return v && v.id && channelId && (!v.channelId || v.channelId === channelId);
      }).map(function (v) {
        var out = {};
        var key;
        if (v && typeof v === "object") {
          for (key in v) {
            if (Object.prototype.hasOwnProperty.call(v, key)) out[key] = v[key];
          }
        }
        if (!out.channelId) out.channelId = channelId;
        if (!out.channelName) out.channelName = name;
        return out;
      });
    });
  } catch (e) { if (throwOnError) throw e; return []; }
}
