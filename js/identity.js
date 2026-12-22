// Device identity and signed requests.
//
// Each device keeps a 32-byte seed. The TV and the Android app get a fixed seed
// from their launcher (see js/launch.js); a browser makes a random one once.
// Two values come from the seed and neither reveals it:
//   device ID  = kind + "-" + first 40 hex of HMAC(seed, "bobotv-device-id")
//   device key = HMAC(seed, "bobotv-device-key")      (64 hex)
// The key goes to the server once, when the device joins a family. After that
// every request carries only a signature:
//   HMAC(key, METHOD \n path \n time \n sha256hex(body))
// Chromium 76 safe: WebCrypto HMAC/SHA-256, no optional chaining.
var SEED_KEY = "bobotv.seed";
var KIND_KEY = "bobotv.kind";

var clockOffsetMs = 0; // server time minus device time, learned from a "stale" reply

function storageOf(win) {
  try { return win && win.localStorage ? win.localStorage : null; } catch (e) { return null; }
}

export function toHex(buf) {
  var b = new Uint8Array(buf);
  var s = "";
  for (var i = 0; i < b.length; i++) s += (b[i] + 0x100).toString(16).slice(1);
  return s;
}

export function fromHex(hex) {
  var out = new Uint8Array(hex.length / 2);
  for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

function utf8(text) { return new TextEncoder().encode(String(text)); }

function cryptoOf(win) { return (win && win.crypto) || globalThis.crypto; }

async function hmacHex(subtle, keyBytes, text) {
  var key = await subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await subtle.sign("HMAC", key, utf8(text)));
}

export async function sha256hex(text, win) {
  return toHex(await cryptoOf(win).subtle.digest("SHA-256", utf8(text || "")));
}

// Reads the seed (launcher or saved), or makes and saves a random one.
export function readSeed(win) {
  var store = storageOf(win);
  var seed = "";
  var kind = "";
  try { seed = (store && store.getItem(SEED_KEY)) || ""; kind = (store && store.getItem(KIND_KEY)) || ""; } catch (e) { seed = ""; }
  var mem = win && win.BOBOTV_LAUNCH;
  if (!seed && mem && mem.seed) { seed = mem.seed; kind = mem.kind || "web"; }
  if (!/^[0-9a-f]{64}$/.test(seed)) {
    var bytes = new Uint8Array(32);
    cryptoOf(win).getRandomValues(bytes);
    seed = toHex(bytes);
    kind = "web";
    try { if (store) { store.setItem(SEED_KEY, seed); store.setItem(KIND_KEY, kind); } } catch (e) { /* memory only */ }
  }
  if (kind !== "tv" && kind !== "and" && kind !== "atv") kind = "web";
  return { seed: seed, kind: kind };
}

export async function deriveIdentity(seed, kind, win) {
  var subtle = cryptoOf(win).subtle;
  var seedBytes = fromHex(seed);
  var idHex = await hmacHex(subtle, seedBytes, "bobotv-device-id");
  var keyHex = await hmacHex(subtle, seedBytes, "bobotv-device-key");
  return { deviceId: kind + "-" + idHex.slice(0, 40), deviceKey: keyHex, kind: kind };
}

export function getIdentity(win) {
  var s = readSeed(win);
  return deriveIdentity(s.seed, s.kind, win);
}

export async function signRequest(identity, method, path, time, body, win) {
  var base = String(method).toUpperCase() + "\n" + path + "\n" + time + "\n" + (await sha256hex(body || "", win));
  return hmacHex(cryptoOf(win).subtle, fromHex(identity.deviceKey), base);
}

// A fetch that signs every request. `opts.body` is an object (sent as JSON
// text) or undefined. A "stale" reply carries the server time; the device
// corrects its clock and retries once (a TV clock can be minutes off).
export function createSigner(identity, deps) {
  var d = deps || {};
  var fetchFn = d.fetch || function (u, o) { return fetch(u, o); };
  var now = d.now || function () { return Date.now(); };
  var win = d.win;
  async function send(path, opts, retried) {
    var o = opts || {};
    var method = (o.method || "GET").toUpperCase();
    var text = o.body === undefined ? "" : JSON.stringify(o.body);
    var time = String(Math.round(now() + clockOffsetMs));
    var sig = await signRequest(identity, method, path, time, text, win);
    var init = {
      method: method,
      headers: { "x-bobo-device": identity.deviceId, "x-bobo-time": time, "x-bobo-sig": sig },
      cache: "no-store"
    };
    if (method !== "GET") { init.body = text; init.headers["Content-Type"] = "text/plain"; }
    if (o.signal) init.signal = o.signal;
    if (o.keepalive) init.keepalive = true;
    var res = await fetchFn(path, init);
    if (res && res.status === 401 && !retried) {
      var info = null;
      try { info = await res.clone().json(); } catch (e) { info = null; }
      if (info && info.error === "stale" && typeof info.serverTime === "number") {
        clockOffsetMs = info.serverTime - now();
        return send(path, opts, true);
      }
    }
    return res;
  }
  return function signedFetch(path, opts) { return send(path, opts, false); };
}

// The key travels once: only on create and join.
export function enrollmentBody(identity, extra) {
  var body = { deviceId: identity.deviceId, deviceKey: identity.deviceKey };
  for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) body[k] = extra[k]; }
  return body;
}

export function defaultDeviceName(kind, userAgent) {
  if (kind === "tv") return "Samsung TV";
  if (kind === "and") return "Android phone";
  if (kind === "atv") return "Android TV";
  var ua = String(userAgent || "");
  if (/iPad/.test(ua)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android phone" : "Android tablet";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows PC";
  return "Browser";
}

export function resetClockOffset() { clockOffsetMs = 0; }
