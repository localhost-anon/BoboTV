// js/shorts.js
// Detect & drop YouTube Shorts / vertical mobile clips so the feed shows full
// videos only. A video is treated as a Short if its title is tagged #shorts, or
// its duration is at/under the short threshold (default 60s). Live / unknown
// duration (0) is NOT a short. Pure helpers — unit-tested.
var SHORT_MAX_SECONDS = 60;

export function isShort(video, maxSeconds) {
  if (!video) return false;
  var max = typeof maxSeconds === "number" ? maxSeconds : SHORT_MAX_SECONDS;
  var title = video.title ? String(video.title) : "";
  if (/#shorts\b/i.test(title)) return true;
  var dur = video.durationSeconds;
  if (typeof dur === "number" && dur > 0 && dur <= max) return true;
  return false;
}

export function filterShorts(videos, maxSeconds) {
  if (!videos || !videos.length) return [];
  return videos.filter(function (v) { return !isShort(v, maxSeconds); });
}
