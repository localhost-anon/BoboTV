// Classic script, loaded first in <head>. A launcher (the TV start page or the
// Android app) opens the site as  /#s=<64 hex seed>&k=<tv|and>.  This script
// saves the seed on the device and removes it from the address bar before any
// other script (analytics included) can read the URL. The part after "#" is
// never sent to the server. Chromium 76 safe: no modern syntax.
//
// A seed in a link is trusted only inside the real launchers (the TV web
// runtime or an Android WebView), and it never replaces a seed this device
// already has. Otherwise a crafted link could give a browser an identity that
// someone else knows.
(function (w) {
  function take(hash) {
    var out = { seed: "", kind: "" };
    var parts = String(hash || "").replace(/^#/, "").split("&");
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split("=");
      if (kv[0] === "s" && /^[0-9a-f]{64}$/.test(kv[1] || "")) out.seed = kv[1];
      if (kv[0] === "k" && (kv[1] === "tv" || kv[1] === "and")) out.kind = kv[1];
    }
    return out;
  }
  function fromLauncher(kind, ua) {
    ua = String(ua || "");
    if (kind === "tv") return /Tizen/.test(ua);
    if (kind === "and") return /; wv\)/.test(ua);
    return false;
  }
  function accept(got, stored, ua) {
    if (!got || !got.seed || !fromLauncher(got.kind, ua)) return false;
    return !stored || stored === got.seed;
  }
  w.BOBOTV_TAKE_LAUNCH = take;
  w.BOBOTV_ACCEPT_LAUNCH = accept;
  var loc = w.location;
  if (!loc || !loc.hash) return;
  var got = take(loc.hash);
  var stored = null;
  try { stored = w.localStorage.getItem("bobotv.seed"); } catch (e) { stored = null; }
  if (accept(got, stored, w.navigator && w.navigator.userAgent)) {
    try {
      w.localStorage.setItem("bobotv.seed", got.seed);
      w.localStorage.setItem("bobotv.kind", got.kind || "web");
    } catch (e) { w.BOBOTV_LAUNCH = got; } // storage blocked: keep it in memory
  }
  try { w.history.replaceState(null, "", loc.pathname + loc.search); } catch (e) { /* ignore */ }
})(typeof window !== "undefined" ? window : this);
