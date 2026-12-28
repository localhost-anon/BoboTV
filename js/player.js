// js/player.js
// Player overlay. Migrated to the YouTube IFrame Player API so we can report
// each auto-advance (for the "still watching?" guard) and pause/resume. The
// channel ordering is computed by the caller (channelPlaylist) and passed in.
// buildEmbedUrl is kept as a native-playlist fallback.

import { nextUpItem } from "./upnext.js";

export function buildEmbedUrl(videoId, playlistIds) {
  const params = new URLSearchParams({
    rel: "0", autoplay: "1", controls: "1", fs: "1", playsinline: "1"
  });
  if (playlistIds && playlistIds.length > 1) {
    params.set("playlist", playlistIds.join(","));
    params.set("loop", "1");
  }
  return `https://www.youtube.com/embed/${videoId}?${params.toString()}`;
}

// Pure: the playerVars object handed to YT.Player. `origin` should be the
// page's own origin (required by the IFrame API and part of staying off
// YouTube's "confirm you're not a bot" challenge for embedded playback).
export function buildPlayerVars(playlistIds, origin, startSeconds) {
  // hl=en asks the embed for English. The IFrame API has no call to pick an
  // audio track; on a dubbed video the embed plays the original track.
  const v = { rel: "0", autoplay: "1", controls: "1", fs: "1", playsinline: "1", hl: "en" };
  if (playlistIds && playlistIds.length > 1) {
    v.playlist = playlistIds.join(",");
    v.loop = "1";
  }
  if (Number.isFinite(startSeconds) && startSeconds >= 1) v.start = Math.floor(startSeconds);
  if (origin) v.origin = origin;
  return v;
}

const START_TIMEOUT = 15000;

// Pure: a short reason code for a failed start. The app counts it (no video
// ID) and puts it in a sent report.
//   yt_<code>       the YouTube player's onError code (2, 5, 100, 101, 150 ...)
//   timeout_<stage> nothing played in 15 s; stage = api (script not loaded),
//                   player (no ready event), buffering or start (ready, no frame)
//   autoplay_blocked, api_load, play_threw, not_allowed
export function failureReason(kind, data, stage) {
  if (kind === "yt") return "yt_" + (/^[0-9]{1,4}$/.test(String(data)) ? String(data) : "unknown");
  if (kind === "timeout") return "timeout_" + (/^[a-z]{1,12}$/.test(stage || "") ? stage : "start");
  return /^[a-z_]{1,30}$/.test(kind || "") ? kind : "unknown";
}
let apiReady = null;
function loadApi() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (apiReady) return apiReady;
  apiReady = new Promise(function (resolve, reject) {
    const tag = document.createElement("script");
    const previous = window.onYouTubeIframeAPIReady;
    const timer = setTimeout(failed, START_TIMEOUT);
    function cleanup() {
      clearTimeout(timer);
      tag.onerror = null;
      if (window.onYouTubeIframeAPIReady === ready) window.onYouTubeIframeAPIReady = previous;
    }
    function failed() {
      cleanup();
      tag.remove();
      apiReady = null;
      reject(new Error("Player API unavailable"));
    }
    function ready() {
      if (!window.YT || !window.YT.Player) { failed(); return; }
      cleanup();
      if (typeof previous === "function") { try { previous(); } catch (e) {} }
      resolve();
    }
    window.onYouTubeIframeAPIReady = ready;
    tag.onerror = failed;
    tag.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(tag);
  });
  return apiReady;
}

// The YouTube API may finish loading after Back or a retry. Only the current
// session can create a player, update history or change the visible controls.
let session = null;
let player = null;
let upNextList = [];
let chipEl = null, chipThumb = null, chipTitle = null;
const UP_NEXT_LEAD_S = 10;

function playingVideoId() {
  try {
    var data = player && player.getVideoData ? player.getVideoData() : null;
    return (data && data.video_id) || null;
  } catch (e) { return null; }
}

// Never replace a saved position with an unstarted or stale iframe's zero.
export function getPlaybackSnapshot() {
  if (!player || !session || !session.played) return null;
  const id = playingVideoId() || session.id;
  if (id !== session.id) return null;
  try {
    const pos = player.getCurrentTime();
    if (!Number.isFinite(pos) || pos <= 0) return null;
    return { videoId: id, positionSeconds: pos, durationSeconds: player.getDuration ? player.getDuration() : 0 };
  } catch (e) { return null; }
}

function buildChip() {
  chipEl = document.createElement("div");
  chipEl.className = "upnext hidden";
  chipThumb = document.createElement("img");
  chipThumb.className = "upnext__thumb";
  chipThumb.setAttribute("alt", "");
  var body = document.createElement("div");
  body.className = "upnext__body";
  var label = document.createElement("div");
  label.className = "upnext__label";
  label.textContent = "Up next";
  chipTitle = document.createElement("div");
  chipTitle.className = "upnext__title";
  body.appendChild(label);
  body.appendChild(chipTitle);
  chipEl.appendChild(chipThumb);
  chipEl.appendChild(body);
  return chipEl;
}

function showChip(item) {
  if (!chipEl) return;
  if (chipEl.dataset.videoId === item.id && !chipEl.classList.contains("hidden")) return;
  chipEl.dataset.videoId = item.id;
  if (item && item.thumbnail) {
    chipThumb.src = item.thumbnail;
    chipThumb.style.display = "";
  } else {
    chipThumb.removeAttribute("src");
    chipThumb.style.display = "none";
  }
  chipTitle.textContent = (item && item.title) || "";
  chipEl.classList.remove("hidden");
}

function hideChip() { if (chipEl) chipEl.classList.add("hidden"); }

// Paused badge: the TV remote cannot reach YouTube's own controls, so OK
// toggles playback and this badge says how to resume.
var pausedEl = null;
// Phones and tablets have no OK button: a touch-only screen (no hover, coarse
// pointer) says "Tap to play". The TV remote and desktop keep "Press OK".
export function pausedLabel(win) {
  var touchOnly = false;
  try { touchOnly = !!(win && win.matchMedia && win.matchMedia("(hover: none) and (pointer: coarse)").matches); } catch (e) {}
  return touchOnly ? "Tap to play" : "Press OK to play";
}
function buildPausedBadge() {
  pausedEl = document.createElement("div");
  pausedEl.className = "bt-paused hidden";
  pausedEl.setAttribute("aria-hidden", "true");
  pausedEl.innerHTML = '<div class="bt-paused__badge"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg></div>' +
    '<div class="bt-paused__text">' + pausedLabel(typeof window !== "undefined" ? window : null) + '</div>';
  return pausedEl;
}
function setPausedBadge(show) {
  if (!pausedEl) return;
  if (show) pausedEl.classList.remove("hidden");
  else pausedEl.classList.add("hidden");
}

// Loading screen over the player: the video's dimmed thumbnail, its title and
// a spinner. It covers the black frame until the video plays, on the first
// video and on each auto-play to the next one. pointer-events:none (CSS) keeps
// taps reaching the YouTube player underneath.
var loaderEl = null;
var loaderImg = null;
var loaderTitle = null;
function buildLoader() {
  loaderEl = document.createElement("div");
  loaderEl.className = "bt-vloader hidden";
  loaderEl.setAttribute("role", "status");
  loaderImg = document.createElement("img");
  loaderImg.className = "bt-vloader__thumb";
  loaderImg.setAttribute("alt", "");
  const shade = document.createElement("div");
  shade.className = "bt-vloader__shade";
  const body = document.createElement("div");
  body.className = "bt-vloader__body";
  const spin = document.createElement("div");
  spin.className = "spinner bt-vloader__spinner";
  const label = document.createElement("div");
  label.className = "bt-vloader__label";
  label.textContent = "Getting your video ready…";
  loaderTitle = document.createElement("div");
  loaderTitle.className = "bt-vloader__title";
  body.appendChild(spin);
  body.appendChild(label);
  body.appendChild(loaderTitle);
  loaderEl.appendChild(loaderImg);
  loaderEl.appendChild(shade);
  loaderEl.appendChild(body);
  return loaderEl;
}
function showLoader(item) {
  if (!loaderEl) return;
  const v = item || {};
  loaderTitle.textContent = v.title || "";
  if (v.thumbnail) {
    loaderImg.src = v.thumbnail;
    loaderImg.style.display = "";
  } else {
    loaderImg.removeAttribute("src");
    loaderImg.style.display = "none";
  }
  loaderEl.setAttribute("aria-label", v.title ? "Loading " + v.title : "Loading video");
  loaderEl.classList.remove("hidden");
  loadHd(v.id);
}
// The stored thumbnail is small (640x480 at most) and looks blurry at full
// screen, so the loader also asks YouTube for its 1280x720 images and swaps one
// in when it arrives. A video without one gets a 404 with a small placeholder
// image, so only an image at least HD_MIN_WIDTH wide counts.
var HD_MIN_WIDTH = 1000;
var loaderToken = 0;
export function hdThumbnails(videoId) {
  if (!videoId) return [];
  return [
    "https://i.ytimg.com/vi_webp/" + videoId + "/maxresdefault.webp",
    "https://i.ytimg.com/vi/" + videoId + "/hq720.jpg"
  ];
}
function loadHd(videoId) {
  const token = ++loaderToken;
  const urls = hdThumbnails(videoId);
  function attempt(i) {
    if (i >= urls.length || typeof Image === "undefined") return;
    const probe = new Image();
    probe.onload = function () {
      if (token !== loaderToken || !loaderImg) return; // a newer video took over
      if ((probe.naturalWidth || 0) < HD_MIN_WIDTH) { attempt(i + 1); return; }
      loaderImg.src = urls[i];
      loaderImg.style.display = "";
    };
    probe.onerror = function () { if (token === loaderToken) attempt(i + 1); };
    probe.src = urls[i];
  }
  attempt(0);
}
function hideLoader() {
  loaderToken++;
  if (loaderEl) loaderEl.classList.add("hidden");
}
function itemFor(id, video) {
  if (video && video.id === id) return video;
  for (var i = 0; i < upNextList.length; i++) {
    if (upNextList[i] && upNextList[i].id === id) return upNextList[i];
  }
  return { id: id };
}

function pollUpNext() {
  try {
    if (!player) return;
    var playing = player.getPlayerState && player.getPlayerState() === 1;
    if (!playing) { hideChip(); return; }
    var dur = player.getDuration ? player.getDuration() : 0;
    var cur = player.getCurrentTime ? player.getCurrentTime() : 0;
    if (dur > 0 && (dur - cur) <= UP_NEXT_LEAD_S) {
      var data = player.getVideoData ? player.getVideoData() : null;
      var curId = data && data.video_id;
      var item = nextUpItem(upNextList, curId);
      if (item) { showChip(item); } else { hideChip(); }
    } else {
      hideChip();
    }
  } catch (e) {}
}

function dispose() {
  if (!session) return;
  clearInterval(session.poll);
  clearTimeout(session.deadline);
  session = null;
  if (player && player.destroy) { try { player.destroy(); } catch (e) {} }
  player = null;
  chipEl = null; chipThumb = null; chipTitle = null; upNextList = [];
  pausedEl = null;
  loaderEl = null; loaderImg = null; loaderTitle = null;
}

export function openPlayer(container, videoId, playlistIds, options) {
  dispose();
  const opts = options || {};
  const current = { id: videoId, played: false, lastSave: 0, deadline: null, poll: null,
    stage: "api", lastState: "", startedAt: Date.now() };
  session = current;
  upNextList = opts.upNext || [];
  container.innerHTML = "";
  container.classList.remove("hidden");
  const mount = document.createElement("div");
  container.appendChild(mount);
  container.appendChild(buildChip());
  container.appendChild(buildPausedBadge());
  container.appendChild(buildLoader());
  showLoader(itemFor(videoId, opts.video));
  const closeBtn = document.createElement("button");
  closeBtn.className = "closebtn";
  closeBtn.setAttribute("aria-label", "Close");
  closeBtn.textContent = "✕";
  if (opts.onClose) closeBtn.addEventListener("click", opts.onClose);
  container.appendChild(closeBtn);

  function checkpoint() {
    const snapshot = getPlaybackSnapshot();
    if (snapshot && opts.onProgress) opts.onProgress(snapshot);
    current.lastSave = Date.now();
    return snapshot;
  }
  function fail(kind, data) {
    if (session !== current) return;
    const snapshot = checkpoint();
    const id = playingVideoId() || current.id;
    const info = {
      reason: failureReason(kind, data, current.stage),
      stage: current.stage,
      lastState: current.lastState,
      elapsedMs: Date.now() - current.startedAt,
      played: current.played
    };
    dispose();
    if (opts.onError) opts.onError(id, snapshot, info);
  }
  function watchStartup() {
    if (!current.deadline) current.deadline = setTimeout(function () { fail("timeout"); }, START_TIMEOUT);
  }
  function onStateChange(event) {
    if (session !== current) return;
    current.lastState = String(event.data);
    if (!current.played) current.stage = event.data === 3 ? "buffering" : "start";
    if (event.data !== 1) hideChip();
    setPausedBadge(event.data === 2 && current.played);
    // Paused or cued before the first frame: the player needs a tap or OK,
    // so get out of the way. PLAYING hides it below.
    if (event.data === 2 || event.data === 5) hideLoader();
    // Buffering. Only a video that has not started can time out. A seek or
    // a slow network during playback must not end playback.
    if (event.data === 3) { if (!current.played) watchStartup(); return; }
    if (event.data === 2) {
      if (current.played) {
        clearTimeout(current.deadline);
        current.deadline = null;
        checkpoint();
      }
      return;
    }
    if (event.data === 0) {
      // Auto-play moves on to the next video in the channel: cover the gap.
      const next = nextUpItem(upNextList, current.id);
      if (next) showLoader(next);
      if (current.played && opts.onVideoEnd) opts.onVideoEnd(current.id);
      current.played = false;
      return;
    }
    if (event.data !== 1) return;
    hideLoader();
    clearTimeout(current.deadline);
    current.deadline = null;
    const id = playingVideoId() || current.id;
    if (opts.canPlay && !opts.canPlay(id)) { fail("not_allowed"); return; }
    const advanced = id !== current.id;
    if (advanced && current.played && opts.onVideoEnd) opts.onVideoEnd(current.id);
    current.id = id;
    current.played = true;
    current.lastSave = Date.now();
    if (opts.onPlaying) opts.onPlaying(id);
    if (advanced && opts.onAdvance) opts.onAdvance();
  }
  watchStartup();
  loadApi().then(function () {
    if (session !== current) return;
    current.stage = "player";
    const instance = new window.YT.Player(mount, {
      width: "100%", height: "100%", videoId: videoId,
      host: "https://www.youtube.com",
      playerVars: buildPlayerVars(playlistIds, window.location.origin, opts.startSeconds),
      events: {
        onReady: function (event) {
          if (session !== current) return;
          if (!current.played) current.stage = "start";
          try { event.target.playVideo(); } catch (err) { fail("play_threw"); }
        },
        onStateChange: onStateChange,
        onError: function (event) { fail("yt", event && event.data); },
        onAutoplayBlocked: function () { fail("autoplay_blocked"); }
      }
    });
    if (session !== current) {
      if (instance.destroy) instance.destroy();
      return;
    }
    player = instance;
    current.poll = setInterval(function () {
      if (session !== current) return;
      pollUpNext();
      if (current.played && Date.now() - current.lastSave >= 10000 &&
          player.getPlayerState && player.getPlayerState() === 1) checkpoint();
    }, 1000);
  }).catch(function () { fail(current.stage === "api" ? "api_load" : "player_threw"); });
}

export function pausePlayer() { if (player && player.pauseVideo) { try { player.pauseVideo(); } catch (e) {} } }
export function playPlayer() { if (player && player.playVideo) { try { player.playVideo(); } catch (e) {} } }
// OK on the remote: pause a playing (or buffering) video, else play it.
export function togglePlayback() {
  if (!player || !player.getPlayerState) return;
  var state;
  try { state = player.getPlayerState(); } catch (e) { return; }
  if (state === 1 || state === 3) pausePlayer();
  else playPlayer();
}

export function closePlayer(container) {
  dispose();
  container.innerHTML = "";
  container.classList.add("hidden");
}
