// js/browse.js
// Pure helpers for Browse-by-channel. No DOM, no network — reshape the
// in-memory feed pools (rawFeedPools) into a picker list and a per-channel,
// newest-first, block-filtered video list. Chromium-76 safe: longhand only.

// Sort videos newest-first by publishedAt. Missing/invalid publishedAt sorts
// last, preserving input order among those (stable). Does not mutate input.
function byNewest(videos) {
  var withIdx = videos.map(function (v, i) { return { v: v, i: i }; });
  withIdx.sort(function (a, b) {
    var ta = a.v && a.v.publishedAt ? Date.parse(a.v.publishedAt) : NaN;
    var tb = b.v && b.v.publishedAt ? Date.parse(b.v.publishedAt) : NaN;
    var ma = isNaN(ta) ? 1 : 0;
    var mb = isNaN(tb) ? 1 : 0;
    if (ma !== mb) return ma - mb;            // valid dates before missing
    if (ma === 1) return a.i - b.i;           // both missing: stable
    if (tb !== ta) return tb - ta;            // newest first
    return a.i - b.i;                         // tie: stable
  });
  return withIdx.map(function (x) { return x.v; });
}

export function browsableChannels(rawFeedPools, hidden, blockedVideos) {
  const blocked = new Set((blockedVideos || []).filter(Boolean).map(function (v) { return v.id; }));
  var hide = {};
  (hidden || []).forEach(function (id) { if (id) hide[id] = true; });
  var out = [];
  (rawFeedPools || []).forEach(function (pool) {
    var videos = (pool || []).filter(function (v) { return v && v.id && !blocked.has(v.id); });
    if (!videos.length) return;
    var first = videos[0];
    var channelId = first && first.channelId;
    if (!channelId || hide[channelId]) return;
    var newest = byNewest(videos)[0];
    out.push({
      channelId: channelId,
      channelName: (first && first.channelName) || channelId,
      thumbnail: (newest && newest.thumbnail) || "",
      count: videos.length
    });
  });
  return out;
}

export function channelVideos(rawFeedPools, channelId, blockedVideos) {
  var blocked = {};
  (blockedVideos || []).forEach(function (b) { if (b && b.id) blocked[b.id] = true; });
  var pools = rawFeedPools || [];
  for (var i = 0; i < pools.length; i++) {
    var videos = (pools[i] || []).filter(Boolean);
    if (!videos.length) continue;
    if (videos[0].channelId !== channelId) continue;
    var kept = videos.filter(function (v) { return !blocked[v.id]; });
    return byNewest(kept);
  }
  return [];
}
