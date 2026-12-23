// js/store.js
const ADDED_KEY = "bobotv.added";
const HIDDEN_KEY = "bobotv.hidden";
const CONFIG_KEY = "bobotv.config";
const BLOCKED_VIDEOS_KEY = "bobotv.blockedVideos";
const LANGUAGE_BLOCKED_KEY = "bobotv.languageBlocked";
const KEYWORDS_KEY = "bobotv.keywords";
const KEYWORD_BLOCKED_KEY = "bobotv.keywordBlocked";
const NOT_FOR_KIDS_KEY = "bobotv.notForKids";

function parseArray(str) {
  if (!str) return [];
  try {
    const v = JSON.parse(str);
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

// Video ids the crawl removed for their language (from /api/feed). Stored so
// the filter works before the first feed load and when a load fails.
export function loadLanguageBlocked(storage) {
  return parseArray(storage.getItem(LANGUAGE_BLOCKED_KEY)).filter(function (id) {
    return typeof id === "string" && id;
  });
}

export function saveLanguageBlocked(storage, ids) {
  if (!Array.isArray(ids)) return;
  try { storage.setItem(LANGUAGE_BLOCKED_KEY, JSON.stringify(ids)); } catch (e) { /* storage full: keep the old list */ }
}

// The family's blocked words (synced). null = never saved: the server's
// starter list applies (js/keywords.js DEFAULT_KEYWORDS).
export function loadKeywords(storage) {
  const raw = storage.getItem(KEYWORDS_KEY);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter(function (k) { return typeof k === "string" && k; }) : null;
  } catch (e) { return null; }
}
export function saveKeywords(storage, list) {
  if (!Array.isArray(list)) return;
  try { storage.setItem(KEYWORDS_KEY, JSON.stringify(list)); } catch (e) { /* storage full */ }
}

// From /api/feed: video ids the family's keywords hide, and followed channels
// that fail the kid check (badge in Parents). Stored like languageBlocked.
function loadIds(storage, key) {
  return parseArray(storage.getItem(key)).filter(function (id) { return typeof id === "string" && id; });
}
function saveIds(storage, key, ids) {
  if (!Array.isArray(ids)) return;
  try { storage.setItem(key, JSON.stringify(ids)); } catch (e) { /* storage full */ }
}
export function loadKeywordBlocked(storage) { return loadIds(storage, KEYWORD_BLOCKED_KEY); }
export function saveKeywordBlocked(storage, ids) { saveIds(storage, KEYWORD_BLOCKED_KEY, ids); }
export function loadNotForKids(storage) { return loadIds(storage, NOT_FOR_KIDS_KEY); }
export function saveNotForKids(storage, ids) { saveIds(storage, NOT_FOR_KIDS_KEY, ids); }

export function loadConfig(storage) {
  const raw = storage.getItem(CONFIG_KEY);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return (v && typeof v === "object") ? v : null;
  } catch (e) { return null; }
}

export function saveConfig(storage, config) {
  if (!config || typeof config !== "object") return;
  storage.setItem(CONFIG_KEY, JSON.stringify(config));
}

export function loadAdded(storage) {
  return parseArray(storage.getItem(ADDED_KEY));
}

export function loadHidden(storage) {
  return parseArray(storage.getItem(HIDDEN_KEY));
}

export function loadBlockedVideos(storage) {
  return parseArray(storage.getItem(BLOCKED_VIDEOS_KEY));
}

// Matches the server limit (api/_state.cjs MAX_CHANNELS).
export const MAX_CHANNELS = 50;
export const CHANNEL_LIMIT_TEXT = "You can add up to " + MAX_CHANNELS + " channels. Remove one first.";

export function atChannelLimit(baked, storage) {
  return effectiveChannels(baked, storage).length >= MAX_CHANNELS;
}

export function addChannel(storage, channel) {
  if (!channel || !channel.id) return;
  unhide(storage, channel.id);
  const added = loadAdded(storage);
  for (let i = 0; i < added.length; i++) {
    if (added[i].id === channel.id) return;
  }
  added.push({ id: channel.id, name: channel.name });
  storage.setItem(ADDED_KEY, JSON.stringify(added));
}

export function hideChannel(storage, id) {
  const hidden = loadHidden(storage);
  if (hidden.indexOf(id) !== -1) return;
  hidden.push(id);
  storage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
}

export function unhide(storage, id) {
  const hidden = loadHidden(storage).filter((h) => h !== id);
  storage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
}

export function effectiveChannels(baked, storage) {
  const added = loadAdded(storage);
  const hidden = loadHidden(storage);
  const out = [];
  const seen = {};
  (baked || []).concat(added).forEach((c) => {
    if (!c || !c.id) return;
    if (seen[c.id]) return;
    if (hidden.indexOf(c.id) !== -1) return;
    seen[c.id] = true;
    out.push({ id: c.id, name: c.name });
  });
  return out;
}

// --- Reconcile helpers (used to sync the localStorage cache with the backend) ---
export function readState(storage) {
  const state = {
    added: loadAdded(storage),
    hidden: loadHidden(storage),
    blockedVideos: loadBlockedVideos(storage),
    limits: loadConfig(storage)
  };
  const keywords = loadKeywords(storage);
  if (keywords) state.keywords = keywords;
  return state;
}

export function blockVideo(storage, video) {
  if (!video || !video.id) return;
  var blockedVideos = loadBlockedVideos(storage);
  for (var i = 0; i < blockedVideos.length; i++) {
    if (blockedVideos[i] && blockedVideos[i].id === video.id) return;
  }
  blockedVideos.push({
    id: video.id,
    title: video.title,
    thumbnail: video.thumbnail,
    channelId: video.channelId,
    channelName: video.channelName,
    blockedAt: video.blockedAt || new Date().toISOString()
  });
  storage.setItem(BLOCKED_VIDEOS_KEY, JSON.stringify(blockedVideos));
}

export function unblockVideo(storage, id) {
  var blockedVideos = loadBlockedVideos(storage).filter(function (video) {
    return !video || video.id !== id;
  });
  storage.setItem(BLOCKED_VIDEOS_KEY, JSON.stringify(blockedVideos));
}

export function writeState(storage, state) {
  const added = (state && state.added) || [];
  const hidden = (state && state.hidden) || [];
  const blockedVideos = (state && state.blockedVideos) || [];
  storage.setItem(ADDED_KEY, JSON.stringify(added));
  storage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
  storage.setItem(BLOCKED_VIDEOS_KEY, JSON.stringify(blockedVideos));
  if (state && state.limits && typeof state.limits === "object") {
    storage.setItem(CONFIG_KEY, JSON.stringify(state.limits));
  }
  if (state && Array.isArray(state.keywords)) saveKeywords(storage, state.keywords);
}

export function isEmptyState(state) {
  if (!state) return true;
  const added = state.added || [];
  const hidden = state.hidden || [];
  const blockedVideos = state.blockedVideos || [];
  return !state.limits && added.length === 0 && hidden.length === 0 && blockedVideos.length === 0;
}
