import { formatDuration } from "./duration.js";

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// One fixed pill tone per channel, so a channel keeps its colour on every
// screen. The palette has six tones (css/orbit.css .tile__channel--t0..t5).
export function channelTone(key) {
  var text = String(key || "");
  var hash = 0;
  for (var i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) % 9973;
  return hash % 6;
}

// YouTube's sddefault image is 4:3 with black bars above and below the
// 16:9 picture. Cards crop the bars (css: .thumb--sd).
export function isLetterboxed(url) {
  return /\/sddefault\.(jpg|webp)/.test(String(url || ""));
}

export function buildTile(video) {
  var tone = channelTone(video.channelId || video.channelName);
  var dur = formatDuration(video && video.durationSeconds);
  var durBadge = dur ? `<span class="tile__dur">${escapeHtml(dur)}</span>` : "";
  return `<div class="tile" tabindex="0" data-video-id="${escapeHtml(video.id)}">` +
    `<div class="tile__thumb">` +
      `<img src="${escapeHtml(video.thumbnail)}"${isLetterboxed(video.thumbnail) ? ' class="thumb--sd"' : ""} alt="" loading="lazy" />` +
      `<span class="tile__play" aria-hidden="true"></span>` +
      durBadge +
    `</div>` +
    `<div class="tile__body">` +
      `<div class="title">${escapeHtml(video.title)}</div>` +
      `<div class="tile__channel tile__channel--t${tone}">${escapeHtml(video.channelName)}</div>` +
    `</div>` +
  `</div>`;
}

export function renderFeed(container, videos, onSelect) {
  container.innerHTML = videos.map(buildTile).join("");
  const tiles = container.querySelectorAll(".tile");
  tiles.forEach((tile) => {
    const select = () => onSelect(tile.dataset.videoId);
    tile.addEventListener("click", select);
    tile.addEventListener("keydown", (e) => { if (e.key === "Enter") select(); });
  });
  if (tiles[0]) tiles[0].focus();
}
