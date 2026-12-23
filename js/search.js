// Client channel search via the backend (/api/search). No API key client-side.
// A 429 from the backend (rate limited) rejects with err.code = "rate_limited"
// so the parent screen can show a specific message; every other failure
// resolves to [] as before.

export var SEARCH_RATE_LIMITED_MESSAGE = "Too many searches right now. Try again in a few minutes.";
export var SEARCH_FAILED_MESSAGE = "Couldn't search right now.";
export var KID_CHECK_FAILED_MESSAGE = "Couldn't check channels for kids right now. Try again in a few minutes.";
export var NOT_FOR_KIDS_MESSAGE = "This channel isn't made for kids on YouTube, so Bobo TV can't add it.";

export function searchErrorMessage(err) {
  if (err && err.code === "rate_limited") return SEARCH_RATE_LIMITED_MESSAGE;
  if (err && err.code === "kid_check") return KID_CHECK_FAILED_MESSAGE;
  return SEARCH_FAILED_MESSAGE;
}

// "2 channels hidden: not made for kids." or "" when none were hidden.
export function hiddenMessage(n) {
  if (!(n > 0)) return "";
  return (n === 1 ? "1 channel" : n + " channels") + " hidden: not made for kids.";
}

// Kid check for one channel before it is added. Resolves {ok}; rejects with
// err.code "rate_limited" or "kid_check" when the check cannot run.
export async function checkChannelKid(channelId, opts) {
  var fetchFn = (opts && opts.fetchFn) || fetch;
  var res;
  try { res = await fetchFn("/api/search?channel=" + encodeURIComponent(channelId)); }
  catch (e) { res = null; }
  if (res && res.status === 429) { var rl = new Error("rate limited"); rl.code = "rate_limited"; throw rl; }
  var json = null;
  if (res && res.ok) { try { json = await res.json(); } catch (e) { json = null; } }
  if (!json) { var err = new Error("kid check unavailable"); err.code = "kid_check"; throw err; }
  return { ok: !!json.ok, share: json.share || 0 };
}

export async function searchChannels(query, opts) {
  var fetchFn = (opts && opts.fetchFn) || fetch;
  var res;
  try { res = await fetchFn("/api/search?q=" + encodeURIComponent(query)); }
  catch (e) { return []; }
  if (res && res.status === 429) {
    var err = new Error("search rate limited");
    err.code = "rate_limited";
    throw err;
  }
  if (res && res.status === 503) {
    var kerr = new Error("kid check unavailable");
    kerr.code = "kid_check";
    throw kerr;
  }
  if (!res || !res.ok) return [];
  try {
    var json = await res.json();
    // How many results the kid check hid (shown as a note under the results).
    if (opts && typeof opts.onHidden === "function") opts.onHidden((json && json.hidden) || 0);
    return (json && json.channels) || [];
  } catch (e) { return []; }
}
