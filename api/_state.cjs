// Cleans a household state from a request body: channels, hidden channels,
// blocked videos and limits. Returns null for a body that is not an object.
const CHANNEL_ID = /^UC[0-9A-Za-z_-]{20,24}$/;
// Size limits for one family. Only visible channels (added and not hidden)
// are crawled, so MAX_CHANNELS bounds what a family costs in YouTube quota.
const MAX_CHANNELS = 50;
const MAX_BLOCKED = 500;
const MAX_SAVED = MAX_CHANNELS + MAX_BLOCKED; // added list, hidden ones included

function visibleCount(state) {
  const hidden = (state && state.hidden) || [];
  const seen = Object.create(null);
  let n = 0;
  ((state && state.added) || []).forEach(function (ch) {
    if (ch && ch.id && !seen[ch.id] && hidden.indexOf(ch.id) < 0) { seen[ch.id] = true; n++; }
  });
  return n;
}

function cleanState(body) {
  if (!body || typeof body !== "object") return null;
  const added = [];
  const rawAdded = Array.isArray(body.added) ? body.added : [];
  for (let i = 0; i < rawAdded.length; i++) {
    const c = rawAdded[i];
    if (c && typeof c.id === "string" && CHANNEL_ID.test(c.id) && !added.some(function (a) { return a.id === c.id; })) {
      added.push({ id: c.id, name: typeof c.name === "string" ? c.name : c.id });
    }
  }
  const hidden = [];
  const rawHidden = Array.isArray(body.hidden) ? body.hidden : [];
  for (let j = 0; j < rawHidden.length; j++) {
    if (typeof rawHidden[j] === "string" && CHANNEL_ID.test(rawHidden[j]) && hidden.indexOf(rawHidden[j]) < 0) hidden.push(rawHidden[j]);
  }
  const blockedVideos = [];
  const seenBlockedVideoIds = Object.create(null);
  const rawBlockedVideos = Array.isArray(body.blockedVideos) ? body.blockedVideos : [];
  for (let k = 0; k < rawBlockedVideos.length; k++) {
    const video = rawBlockedVideos[k];
    if (!video || typeof video !== "object") continue;
    if (typeof video.id !== "string" || !video.id || seenBlockedVideoIds[video.id]) continue;
    if (typeof video.title !== "string" || !video.title) continue;
    const thumbnail = typeof video.thumbnail === "string" ? video.thumbnail : "";
    if (typeof video.channelId !== "string" || !video.channelId) continue;
    if (typeof video.channelName !== "string" || !video.channelName) continue;
    if (typeof video.blockedAt !== "string" || !video.blockedAt) continue;
    seenBlockedVideoIds[video.id] = true;
    blockedVideos.push({
      id: video.id,
      title: video.title,
      thumbnail: thumbnail,
      channelId: video.channelId,
      channelName: video.channelName,
      blockedAt: video.blockedAt
    });
  }
  let limits = null;
  const rl = body.limits;
  if (rl && typeof rl === "object") {
    let budgetMin = typeof rl.budgetMin === "number" && rl.budgetMin > 0 ? Math.floor(rl.budgetMin) : 180;
    if (budgetMin > 1440) budgetMin = 1440;
    const bedtime = typeof rl.bedtime === "string" && /^[0-2][0-9]:[0-5][0-9]$/.test(rl.bedtime) ? rl.bedtime : "22:00";
    const overrideMin = typeof rl.overrideMin === "number" && rl.overrideMin > 0 ? Math.floor(rl.overrideMin) : 15;
    limits = { budgetMin: budgetMin, bedtime: bedtime, bedtimeEnabled: rl.bedtimeEnabled !== false, overrideMin: overrideMin };
  }
  return { added: added, hidden: hidden, blockedVideos: blockedVideos, limits: limits };
}

module.exports = { cleanState, visibleCount, CHANNEL_ID, MAX_CHANNELS, MAX_BLOCKED, MAX_SAVED };
