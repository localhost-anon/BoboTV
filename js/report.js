// App error reports. Sends only the error type, the screen, the platform and
// the app version to /api/report: never video IDs, titles, messages or what a
// child watched. Each kind of error is sent at most once per 10 minutes and
// at most 10 times per launch; the server also stops at 20 per device per day.
export var APP_VERSION = "1.1.0";
var MAX_PER_LAUNCH = 10;
var REPEAT_MS = 10 * 60 * 1000;

export function platformOf(kind) {
  return kind === "tv" ? "tizen" : kind === "and" ? "android" : kind === "atv" ? "androidtv" : "web";
}

// opts: { send(body) -> Promise, platform, version, now }
export function createReporter(opts) {
  var sent = 0;
  var last = {};
  var now = opts.now || function () { return Date.now(); };
  return function report(type, screen) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(type || "")) return false;
    var where = /^[a-z_]{1,20}$/.test(screen || "") ? screen : "app";
    var key = type + " " + where;
    var t = now();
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
