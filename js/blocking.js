export function filterFeedPools(pools, blockedVideos) {
  var blocked = {};
  (blockedVideos || []).forEach(function (video) {
    if (video && video.id) blocked[video.id] = true;
  });
  return (pools || []).map(function (pool) {
    var videos = (pool && pool.videos) || [];
    var kept = videos.filter(function (video) {
      return !(video && blocked[video.id]);
    });
    return {
      channelId: pool && pool.channelId,
      channelName: pool && pool.channelName,
      videos: kept
    };
  }).filter(function (pool) {
    return pool.videos.length > 0;
  });
}

export function findBlockedVideo(blockedVideos, id) {
  var list = blockedVideos || [];
  for (var i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === id) return list[i];
  }
  return null;
}

// Use the same household rules for live pools, saved rows and playback.
// languageBlocked (optional) = video ids the crawl removed for their language.
export function videoAllowed(channels, blockedVideos, languageBlocked) {
  const approved = new Set(channels.map(function (c) { return c.id; }));
  const blocked = new Set(blockedVideos.filter(Boolean).map(function (v) {
    return typeof v === "string" ? v : v.id;
  }));
  (languageBlocked || []).forEach(function (id) { blocked.add(id); });
  return function (video) {
    return !!(video && video.id && approved.has(video.channelId) && !blocked.has(video.id));
  };
}
