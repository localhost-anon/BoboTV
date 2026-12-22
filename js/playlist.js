// Pure helper for auto-play (Approach A: native YouTube playlist param).
// Given the feed's per-channel pools (each pool is one channel's videos in
// display order) and the clicked video id, return the ordered list of video
// ids for that channel rotated so the clicked video plays first. YouTube's
// embed then auto-advances through the rest and (with loop=1) replays the
// channel. No cross-channel bleed. Falls back to [videoId] if not found.
export function channelPlaylist(pools, videoId) {
  const list = pools || [];
  for (let i = 0; i < list.length; i++) {
    const pool = list[i] || [];
    let idx = -1;
    for (let j = 0; j < pool.length; j++) {
      if (pool[j] && pool[j].id === videoId) { idx = j; break; }
    }
    if (idx !== -1) {
      // Guard null entries: fetchFeed can let nulls through, and the match
      // loop above tolerates them — so must this map.
      const ids = pool.map(function (v) { return v && v.id; }).filter(Boolean);
      const at = ids.indexOf(videoId);
      if (at === -1) return [videoId];
      return ids.slice(at).concat(ids.slice(0, at));
    }
  }
  return [videoId];
}
