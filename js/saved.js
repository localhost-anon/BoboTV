// js/saved.js
// Favorites store — videos a child has saved. Per-device (localStorage); the
// video cache stays global. Pure helpers (storage injected), unit-tested.
const KEY = "bobotv.saved";
const CAP = 50;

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

export function saveVideo(storage, video, nowMs) {
  if (!video || !video.id) return;
  const list = load(storage).filter(function (e) { return e && e.video && e.video.id !== video.id; });
  list.unshift({ video: video, savedAt: nowMs || 0 });
  save(storage, list.slice(0, CAP));
}

export function removeVideo(storage, id) {
  save(storage, load(storage).filter(function (e) { return !(e && e.video && e.video.id === id); }));
}

export function isSaved(storage, id) {
  const list = load(storage);
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].video && list[i].video.id === id) return true;
  }
  return false;
}

// Returns the videos, most-recently-saved first.
export function listSaved(storage, limit) {
  const list = load(storage).slice();
  list.sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
  const vids = list.map(function (e) { return e.video; });
  return typeof limit === "number" && limit > 0 ? vids.slice(0, limit) : vids;
}

// Toggle; returns true if now saved, false if now removed.
export function toggleSaved(storage, video, nowMs) {
  if (!video || !video.id) return false;
  if (isSaved(storage, video.id)) { removeVideo(storage, video.id); return false; }
  saveVideo(storage, video, nowMs); return true;
}
