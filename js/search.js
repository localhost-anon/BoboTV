// Client channel search via the backend (/api/search). No API key client-side.
// A 429 from the backend (rate limited) rejects with err.code = "rate_limited"
// so the parent screen can show a specific message; every other failure
// resolves to [] as before.

export var SEARCH_RATE_LIMITED_MESSAGE = "Too many searches right now. Try again in a few minutes.";
export var SEARCH_FAILED_MESSAGE = "Couldn't search right now.";

export function searchErrorMessage(err) {
  return (err && err.code === "rate_limited") ? SEARCH_RATE_LIMITED_MESSAGE : SEARCH_FAILED_MESSAGE;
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
  if (!res || !res.ok) return [];
  try {
    var json = await res.json();
    return (json && json.channels) || [];
  } catch (e) { return []; }
}
