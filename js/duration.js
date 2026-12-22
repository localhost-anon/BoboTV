// Format a duration in seconds as "M:SS" (or "H:MM:SS" when an hour or more).
// Pure, Chromium-76 safe. Returns "" for missing/zero/invalid input so callers
// can hide the badge when no duration is known (e.g. before a re-crawl).
export function formatDuration(seconds) {
  var s = Number(seconds);
  if (!(s > 0)) return "";
  s = Math.floor(s);
  var h = Math.floor(s / 3600);
  var m = Math.floor((s % 3600) / 60);
  var sec = s % 60;
  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  if (h > 0) return h + ":" + pad(m) + ":" + pad(sec);
  return m + ":" + pad(sec);
}
