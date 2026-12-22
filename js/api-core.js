export function uploadsPlaylistId(channelId) {
  if (typeof channelId !== "string" || !channelId.startsWith("UC")) {
    throw new Error(`Not a channel id: ${channelId}`);
  }
  return "UU" + channelId.slice(2);
}

// Build the feed by round-robin across channels with the channel order
// shuffled each call: take each channel's newest, then each channel's
// 2nd-newest, etc. This de-clusters (no two adjacent from the same channel
// when >1 channel) and reshuffles per launch for freshness. Each input list is
// assumed newest-first (the order mapPlaylistItems returns). randFn defaults to
// Math.random; inject a stub for deterministic tests.
export function interleaveChannels(videoLists, randFn) {
  const rand = randFn || Math.random;
  // Fisher–Yates shuffle of the channel lists (copy; don't mutate input).
  const lists = (videoLists || []).slice();
  for (let i = lists.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = lists[i];
    lists[i] = lists[j];
    lists[j] = tmp;
  }
  const out = [];
  let placed = true;
  for (let round = 0; placed; round++) {
    placed = false;
    for (let c = 0; c < lists.length; c++) {
      const list = lists[c] || [];
      if (round < list.length) {
        out.push(list[round]);
        placed = true;
      }
    }
  }
  return out;
}
