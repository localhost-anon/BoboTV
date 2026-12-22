// js/progress.js
// "Continue watching" store — remembers recently-watched videos + position,
// and whether each was watched to the end. The row shows only videos that
// were interrupted partway (isInterrupted), never finished ones.
// Per-device only (localStorage); the video cache stays global. Pure helpers
// (storage injected) so they're unit-tested.
const KEY = "bobotv.progress";
const CAP = 30;
// Stopping in the last few seconds (end card / credits) counts as finished.
const END_MARGIN_S = 15;
const END_FRACTION = 0.95;

function load(storage) {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}
function save(storage, arr) {
  try { storage.setItem(KEY, JSON.stringify(arr)); } catch (e) { /* ignore */ }
}

// Upsert a watched video with its position. Most-recent first; capped at CAP.
// opts.finished = true when the video played to the end.
export function recordProgress(storage, video, positionSeconds, nowMs, opts) {
  if (!video || !video.id) return;
  const list = load(storage).filter(function (e) { return e && e.video && e.video.id !== video.id; });
  list.unshift({
    video: video,
    positionSeconds: positionSeconds > 0 ? positionSeconds : 0,
    updatedAt: nowMs || 0,
    finished: !!(opts && opts.finished)
  });
  // newest-first already (unshift); keep the first CAP
  save(storage, list.slice(0, CAP));
}

// Most-recently-watched first, limited.
export function listProgress(storage, limit) {
  const list = load(storage).slice();
  list.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
  return typeof limit === "number" && limit > 0 ? list.slice(0, limit) : list;
}

// Forget one video: drops its entry (and saved position) from the store, so it
// leaves Continue watching and a replay starts from the beginning.
export function removeProgress(storage, id) {
  if (!id) return false;
  const list = load(storage);
  const kept = list.filter(function (e) { return !(e && e.video && e.video.id === id); });
  if (kept.length === list.length) return false;
  save(storage, kept);
  return true;
}

export function getProgress(storage, id) {
  const list = load(storage);
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].video && list[i].video.id === id) return list[i];
  }
  return null;
}

// Pure: true when the entry was stopped partway — started, not finished, and
// not stopped in the closing seconds (when the duration is known).
export function isInterrupted(entry) {
  if (!entry || !entry.video || entry.finished) return false;
  var pos = entry.positionSeconds;
  if (!(pos > 0)) return false;
  return !reachedEnd(pos, entry.video.durationSeconds);
}

// Pure: position is at (or within the closing seconds of) a known duration.
export function reachedEnd(positionSeconds, durationSeconds) {
  var dur = Number(durationSeconds);
  var pos = Number(positionSeconds) || 0;
  return dur > 0 && (pos >= dur * END_FRACTION || dur - pos <= END_MARGIN_S);
}

// Continue-watching candidates: interrupted only, most recent first, limited.
export function listInterrupted(storage, limit) {
  var list = listProgress(storage).filter(isInterrupted);
  return typeof limit === "number" && limit > 0 ? list.slice(0, limit) : list;
}
