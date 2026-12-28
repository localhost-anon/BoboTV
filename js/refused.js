// js/refused.js
// Pure helpers for a video that YouTube refuses to play in the app (player
// errors 100, 101 and 150). No DOM.
//
// One private video in a playlist makes YouTube refuse the whole list: the
// first video fails with error 150, although it plays alone. So the app first
// opens a refused video again without a playlist. A video that is refused
// alone is hidden on this device for 24 hours and the next one plays.

export var REFUSED_KEY = "bobotv.refused";
export var REFUSED_MS = 24 * 60 * 60 * 1000;
// This many refused videos in a row end the skipping and show the error panel.
export var MAX_REFUSED_IN_ROW = 3;

export function isRefusal(reason) {
  return reason === "yt_100" || reason === "yt_101" || reason === "yt_150";
}

// The next step after a failed start.
//   "solo"   open the same video again without a playlist
//   "skip"   hide the video and play the next one
//   "panel"  show the error panel
// refusedInRow = refused videos in a row before this one.
export function refusalStep(reason, usedPlaylist, refusedInRow) {
  if (!isRefusal(reason)) return "panel";
  if (usedPlaylist) return "solo";
  return (refusedInRow || 0) + 1 >= MAX_REFUSED_IN_ROW ? "panel" : "skip";
}

function read(storage) {
  try {
    var data = JSON.parse(storage.getItem(REFUSED_KEY) || "{}");
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch (e) { return {}; }
}

// Ids that are hidden at time `now`.
export function loadRefused(storage, now) {
  var data = read(storage);
  return Object.keys(data).filter(function (id) { return Number(data[id]) > now; });
}

// Hide a video until now + 24 hours. Expired entries are removed.
export function markRefused(storage, id, now) {
  if (!id) return;
  var data = read(storage);
  var kept = {};
  Object.keys(data).forEach(function (key) { if (Number(data[key]) > now) kept[key] = data[key]; });
  kept[id] = now + REFUSED_MS;
  try { storage.setItem(REFUSED_KEY, JSON.stringify(kept)); } catch (e) {}
}
