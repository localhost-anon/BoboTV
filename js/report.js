// App error reports. Sends only the error type, the screen, the platform and
// the app version to /api/report: never video IDs, titles, messages or what a
// child watched. Each kind of error is sent at most once per 10 minutes and
// at most 10 times per launch; the server also stops at 20 per device per day.
// A sent report (buildDiag) is different: a person presses "Send report" or
// "Send feedback", and it holds the failed video and device details.
export var APP_VERSION = "1.1.0";
var MAX_PER_LAUNCH = 10;
var REPEAT_MS = 10 * 60 * 1000;

export function platformOf(kind) {
  return kind === "tv" ? "tizen" : kind === "and" ? "android" : kind === "atv" ? "androidtv" : "web";
}

// The last 20 app errors on this device (type, screen, time), for a sent
// report. Kept in memory and in localStorage; no video IDs.
var RECENT_KEY = "bobotv.recentErrors";
var MAX_RECENT = 20;
export function rememberError(storage, type, screen, now) {
  var list = recentErrors(storage);
  list.push({ at: new Date(now).toISOString(), type: type, screen: screen });
  if (list.length > MAX_RECENT) list = list.slice(list.length - MAX_RECENT);
  try { if (storage) storage.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) { /* full or blocked */ }
  return list;
}
export function recentErrors(storage) {
  try {
    var v = JSON.parse((storage && storage.getItem(RECENT_KEY)) || "[]");
    return Array.isArray(v) ? v.slice(-MAX_RECENT) : [];
  } catch (e) { return []; }
}

// Pure: the body of a sent report ("Send report" / "Send feedback").
// env: { platform, version, userAgent, width, height, screenWidth,
//        screenHeight, dpr, online, connection, screen, recent }
// failure (playback only): { reason, stage, lastState, elapsedMs, attempts,
//        videoId, title, channelId, channelName, positionSeconds }
export function buildDiag(kind, env, failure, note) {
  var e = env || {};
  var f = failure || {};
  var body = {
    kind: kind === "playback" ? "playback" : "feedback",
    platform: e.platform || "web",
    version: e.version || APP_VERSION,
    userAgent: e.userAgent || "",
    viewport: (e.width || 0) + "x" + (e.height || 0),
    screenSize: (e.screenWidth || 0) + "x" + (e.screenHeight || 0),
    dpr: e.dpr || 1,
    online: e.online !== false,
    connection: e.connection || "",
    screen: e.screen || "app",
    recent: e.recent || []
  };
  ["reason", "stage", "lastState", "videoId", "title", "channelId", "channelName"].forEach(function (k) {
    if (f[k]) body[k] = String(f[k]);
  });
  ["elapsedMs", "attempts", "positionSeconds"].forEach(function (k) {
    if (typeof f[k] === "number" && isFinite(f[k])) body[k] = f[k];
  });
  if (note) body.note = String(note);
  return body;
}

// opts: { send(body) -> Promise, platform, version, now, storage }
export function createReporter(opts) {
  var sent = 0;
  var last = {};
  var now = opts.now || function () { return Date.now(); };
  return function report(type, screen) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(type || "")) return false;
    var where = /^[a-z_]{1,20}$/.test(screen || "") ? screen : "app";
    var key = type + " " + where;
    var t = now();
    try { rememberError(opts.storage, type, where, t); } catch (e) { /* best effort */ }
    if (sent >= MAX_PER_LAUNCH || (last[key] !== undefined && t - last[key] < REPEAT_MS)) return false;
    last[key] = t;
    sent++;
    try {
      Promise.resolve(opts.send({ type: type, screen: where, platform: opts.platform || "web", version: opts.version || APP_VERSION }))
        .catch(function () { /* best effort */ });
    } catch (e) { /* best effort */ }
    return true;
  };
}
