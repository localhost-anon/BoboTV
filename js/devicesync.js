// Per-device data on the server: favorites, watch progress and today's
// minutes. Stored under this device's ID, so a reinstall gets them back.
//
// Rule: a device that has never synced (fresh install, or a restore) merges
// the server copy into its local copy. After the first sync the device is the
// only writer of its own record, so the local copy wins: a removed favorite
// stays removed. Today's minutes always take the larger value for the same
// day, so a reinstall cannot reset the daily limit.
export var SAVED_KEY = "bobotv.saved";
export var PROGRESS_KEY = "bobotv.progress";
export var USAGE_KEY = "bobotv.usage";
export var SYNCED_KEY = "bobotv.deviceSynced";
export var PUSH_EVERY_MS = 5 * 60 * 1000;

function read(storage, key, fallback) {
  try { var raw = storage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
}
function write(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full */ }
}

function unionBy(a, b, idOf, timeOf, cap) {
  var byId = {};
  var order = [];
  (a || []).concat(b || []).forEach(function (e) {
    var id = idOf(e);
    if (!id) return;
    if (!byId[id]) { order.push(id); byId[id] = e; return; }
    if ((timeOf(e) || 0) > (timeOf(byId[id]) || 0)) byId[id] = e;
  });
  var list = order.map(function (id) { return byId[id]; });
  list.sort(function (x, y) { return (timeOf(y) || 0) - (timeOf(x) || 0); });
  return list.slice(0, cap);
}

function videoId(e) { return e && e.video && e.video.id; }

export function mergeUsage(local, remote) {
  var l = local && local.date ? local : null;
  var r = remote && remote.date ? remote : null;
  if (!l) return r;
  if (!r) return l;
  if (l.date !== r.date) return l.date > r.date ? l : r;
  return {
    date: l.date,
    usedMin: Math.max(Number(l.usedMin) || 0, Number(r.usedMin) || 0),
    grantedMin: Math.max(Number(l.grantedMin) || 0, Number(r.grantedMin) || 0)
  };
}

export function mergeDeviceData(local, remote, firstSync) {
  var l = local || {};
  var r = remote || {};
  return {
    saved: firstSync ? unionBy(l.saved, r.saved, videoId, function (e) { return e.savedAt; }, 50) : (l.saved || []),
    progress: firstSync ? unionBy(l.progress, r.progress, videoId, function (e) { return e.updatedAt; }, 30) : (l.progress || []),
    usage: mergeUsage(l.usage, r.usage)
  };
}

export function snapshot(storage, nowMs) {
  return {
    saved: read(storage, SAVED_KEY, []),
    progress: read(storage, PROGRESS_KEY, []),
    usage: read(storage, USAGE_KEY, null),
    updatedAt: nowMs || 0
  };
}

// Pulls the server copy and merges it into local storage. Resolves true when
// local data changed.
export async function pullDeviceData(storage, load) {
  var remote = await load();
  if (!remote) return false;
  var first = !read(storage, SYNCED_KEY, false);
  var before = snapshot(storage, 0);
  var next = mergeDeviceData(before, remote, first);
  var changed = JSON.stringify(next.saved) !== JSON.stringify(before.saved) ||
    JSON.stringify(next.progress) !== JSON.stringify(before.progress) ||
    JSON.stringify(next.usage) !== JSON.stringify(before.usage);
  if (changed) {
    write(storage, SAVED_KEY, next.saved);
    write(storage, PROGRESS_KEY, next.progress);
    if (next.usage) write(storage, USAGE_KEY, next.usage);
  }
  return changed;
}

export async function pushDeviceData(storage, save, nowMs, keepalive) {
  var ok = await save(snapshot(storage, nowMs), keepalive);
  if (ok) write(storage, SYNCED_KEY, true);
  return ok;
}
