// Classic script, loaded first in <head>. A launcher (the TV start page or the
// Android app) opens the site as  /#s=<64 hex seed>&k=<tv|and>.  This script
// saves the seed on the device and removes it from the address bar before any
// other script (analytics included) can read the URL. The part after "#" is
// never sent to the server. Chromium 76 safe: no modern syntax.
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
  w.BOBOTV_TAKE_LAUNCH = take;
  var loc = w.location;
  if (!loc || !loc.hash) return;
  var got = take(loc.hash);
  if (got.seed) {
    try {
      w.localStorage.setItem("bobotv.seed", got.seed);
      w.localStorage.setItem("bobotv.kind", got.kind || "web");
    } catch (e) { w.BOBOTV_LAUNCH = got; } // storage blocked: keep it in memory
  }
  try { w.history.replaceState(null, "", loc.pathname + loc.search); } catch (e) { /* ignore */ }
})(typeof window !== "undefined" ? window : this);
