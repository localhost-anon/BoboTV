// js/app.js
import { fetchFeed } from "./api.js";
import { buildFeed } from "./popularity.js";
import { openPlayer, closePlayer, pausePlayer, playPlayer, getPlaybackSnapshot, togglePlayback } from "./player.js";
import { effectiveChannels, loadConfig, loadBlockedVideos, blockVideo, hideChannel, readState, loadLanguageBlocked, saveLanguageBlocked,
  loadKeywords, loadKeywordBlocked, saveKeywordBlocked, saveNotForKids } from "./store.js";
import { compile as compileKeywords, matches as keywordMatches, DEFAULT_KEYWORDS } from "./keywords.js";
import { openParent, closeParent } from "./parent.js";
import { searchChannels, checkChannelKid } from "./search.js";
import { loadRemote, saveRemote, requestCrawl, checkFamily, createFamily, joinFamily, newJoinCode, removeDevice, loadDeviceData, saveDeviceData } from "./remote.js";
import { getIdentity, createSigner, enrollmentBody, defaultDeviceName } from "./identity.js";
import { pullDeviceData, pushDeviceData, PUSH_EVERY_MS } from "./devicesync.js";
import { runSetup } from "./setup.js";
import { isBlockedReply, showBlocked } from "./blocked.js";
import { createReporter, platformOf, APP_VERSION, buildDiag, recentErrors } from "./report.js";
import { showLoading, hideLoading, showFeedLoader } from "./loading.js";
import { createAppendFeed } from "./appendfeed.js";
import { isLetterboxed } from "./feed.js";
import { createSectionedFeed } from "./sections.js";
import { initFocusRing } from "./focusring.js";
import { recordProgress, listInterrupted, reachedEnd, getProgress, isInterrupted, removeProgress } from "./progress.js";
import { filterShorts, isShort } from "./shorts.js";
import { toggleSaved, isSaved, listSaved } from "./saved.js";
import { channelPlaylist } from "./playlist.js";
import { nextUpItem } from "./upnext.js";
import { refusalStep, isRefusal, loadRefused, markRefused } from "./refused.js";
import { defaultConfig, resetIfNewDay, accrue, evaluate, minutesUntilLimit, grantOverride, overrideRemaining } from "./limits.js";
import { createStillWatching } from "./stillwatching.js";
import { createHousehold } from "./household.js";
import { videoAllowed, findBlockedVideo } from "./blocking.js";
import { browsableChannels, channelVideos } from "./browse.js";
import { buildMathGate, moveKeypadFocus } from "./mathgate.js";
import { arrowDirection } from "./spatial.js";

function browseColumns() {
  return window.innerWidth <= 767 ? 2 : window.innerWidth <= 1279 ? 3 : 4;
}
const feedEl = document.getElementById("feed");
const playerEl = document.getElementById("player");
const parentEl = document.getElementById("parent");
const parentsBtn = document.getElementById("parents-btn");
const refreshBtn = document.getElementById("refresh-btn");
const messageEl = document.getElementById("message");
const allDoneEl = document.getElementById("allDone");
const quickBlockEl = document.getElementById("quickBlock");
const channelsBtn = document.getElementById("channels-btn");
const browseEl = document.getElementById("browse");
// On Samsung TVs the star competes with D-pad moves for the first 680 ms.
// Keep it still in Channels and let the first Home arrow finish the greeting.
const tizenTV = /SMART-TV/i.test(navigator.userAgent) && /Tizen/i.test(navigator.userAgent);
if (tizenTV) {
  browseEl.classList.add("star-settled");
  feedEl.classList.add("feed--tizen");
}
let homeStarPending = tizenTV;
const timeRemainingEl = document.getElementById("time-remaining");
const onboarding = document.getElementById("onboarding");
const household = createHousehold(window.localStorage,
  function () { return loadRemote(apiRequest, rememberFamily); },
  function (state) { return saveRemote(state, apiRequest); });
// Set in start(): this device's identity and its signed fetch.
let identity = null;
let signedFetch = null;
const DEVICES_KEY = "bobotv.devices";
const ENROLLED_KEY = "bobotv.enrolled";
let limitReason = null;
let deadlineTimer = null;
let feedRequest = 0;
let started = false;
const SYNC_WAIT_MS = 2000; // Longest launch wait for the household sync.
let parentReturn = null;
let lastModalFocus = null;
const USAGE_KEY = "bobotv.usage";
const TICK_MS = 30000;       // 30s
const TICK_MIN = 0.5;        // minutes added per tick
const GRACE_MS = 90000;      // still-watching grace
let usage = { date: "", usedMin: 0, grantedMin: 0 };
let warnedToday = false;
let swGraceTimer = null;

let bakedChannels = [];
let suggestedChannels = [];
let rawFeedPools = []; // cached per-channel video pools from the backend
let feedPools = []; // visible feed pools after local quick-block filtering
let quickBlockState = null;
let browseView = null; // "picker" | "grid" | null (closed)
let browseChannelId = null; // channel whose grid is open
let browseGrid = null; // appendfeed instance for channel grid
let playerReturn = "feed"; // where Back from player returns: "feed" | "browse"

// Home is a sectioned feed (Continue Watching → Popular → per-channel rows)
// with geometry-based D-pad nav. (Browse still uses the grid append-feed.)
const sfeed = createSectionedFeed(feedEl, {
  rowCap: 12,
  onSelect: onSelect,
  onLongPress: openQuickBlockMenu,
  onExitTop: function () { if (parentsBtn && !activeSurface()) parentsBtn.focus(); }
});

// Simple inline-SVG icons for the state screens (no emoji-as-icons).
var STATE_ICONS = {
  tv: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="20" height="13" rx="2"/><path d="M8 21h8"/><path d="M9 6l3-3 3 3"/></svg>',
  sad: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 15.5a4 4 0 0 1 7 0"/><path d="M9 9h.01M15 9h.01"/></svg>',
  wifi: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/><path d="M3 3l18 18"/></svg>'
};
// Render a friendly state into #message: icon + title + optional hint + action.
function showState(opts) {
  messageEl.innerHTML = "";
  var icon = document.createElement("div");
  icon.className = "message__icon";
  icon.innerHTML = STATE_ICONS[opts.icon] || STATE_ICONS.tv;
  messageEl.appendChild(icon);
  var title = document.createElement("div");
  title.className = "message__title";
  title.textContent = opts.title || "";
  messageEl.appendChild(title);
  if (opts.hint) {
    var hint = document.createElement("div");
    hint.className = "message__hint";
    hint.textContent = opts.hint;
    messageEl.appendChild(hint);
  }
  messageEl.classList.remove("hidden");
  if (opts.actionLabel) {
    var btn = document.createElement("button");
    btn.className = "bt-btn message__action";
    btn.type = "button";
    btn.textContent = opts.actionLabel;
    btn.addEventListener("click", opts.onAction || function () {});
    messageEl.appendChild(btn);
    if (!activeSurface()) btn.focus();
  }
}
function showMessage(text) { showState({ icon: "tv", title: text }); }
function hideMessage() { messageEl.classList.add("hidden"); messageEl.innerHTML = ""; }

function isPlayerOpen() { return !playerEl.classList.contains("hidden"); }
function isParentOpen() { return !parentEl.classList.contains("hidden"); }
function isQuickBlockOpen() { return !!quickBlockEl && !quickBlockEl.classList.contains("hidden"); }
function isBrowseOpen() { return !!browseEl && !browseEl.classList.contains("hidden"); }

function loadUsage() {
  try { var r = window.localStorage.getItem(USAGE_KEY); if (r) return JSON.parse(r); } catch (e) {}
  return { date: "", usedMin: 0, grantedMin: 0 };
}
function saveUsage() {
  try { window.localStorage.setItem(USAGE_KEY, JSON.stringify(usage)); } catch (e) {}
}
function currentConfig() {
  var c = loadConfig(window.localStorage);
  return c ? c : defaultConfig();
}

function updateTimeRemaining() {
  if (!timeRemainingEl) return;
  var cfg = currentConfig();
  var budgetMin = cfg.budgetMin || 180;
  var usedMin = usage.usedMin || 0;
  var totalBudget = budgetMin;
  var remaining = Math.ceil(overrideRemaining(usage, new Date()) || Math.max(0, budgetMin - usedMin));

  var hours = Math.floor(remaining / 60);
  var mins = remaining % 60;

  // "H:MM left" (colon style, matches the design), e.g. 78 -> "1:18 left".
  timeRemainingEl.textContent = hours + ":" + (mins < 10 ? "0" : "") + mins + " left";

  // Mini progress bar in the time pill: share of the daily budget already used.
  var barFill = document.getElementById("time-bar-fill");
  if (barFill) {
    var pct = totalBudget > 0 ? Math.round((usedMin / totalBudget) * 100) : 0;
    if (pct < 0) pct = 0;
    if (pct > 100) pct = 100;
    barFill.style.width = pct + "%";
  }
}

function mobileLayout() {
  return window.matchMedia("(max-width: 1279px)").matches;
}

function extraTimeLabel() {
  const minutes = currentConfig().overrideMin || defaultConfig().overrideMin;
  return "Add " + minutes + (minutes === 1 ? " minute" : " minutes");
}

function showAllDone(reason) {
  limitReason = reason;
  disarmExit();
  // Retire covered screens and timers before mounting the only active gate.
  if (isParentOpen()) closeParent(parentEl);
  if (isQuickBlockOpen()) closeQuickBlock();
  if (isStillWatchingOpen() || swGraceTimer) closeStillWatching();
  if (isPlayerOpen()) stopPlayer();
  if (isBrowseOpen()) closeBrowse();
  if (onboarding) onboarding.classList.add("hidden");
  setActiveTab("home");
  var bedtime = /bed/i.test(String(reason || ""));
  document.getElementById("app").classList.add("at-limit");
  allDoneEl.className = "alldone " + (bedtime ? "alldone--night" : "alldone--day");
  allDoneEl.innerHTML = "";

  var card = document.createElement("div");
  card.className = "alldone__card";
  const art = document.getElementById(bedtime ? "night-art" : "day-art");
  if (art) card.appendChild(art.content.cloneNode(true));

  var title = document.createElement("div");
  title.className = "alldone__title";
  title.textContent = bedtime ? "Time for bed" : "All done for now";
  card.appendChild(title);

  var sub = document.createElement("div");
  sub.className = "alldone__sub";
  sub.textContent = bedtime ? "Sweet dreams — see you tomorrow!" :
    mobileLayout() ? "That’s all for today. Screen time resets at midnight." : "Great watching today. See you next time!";
  card.appendChild(sub);

  // Bedtime is final. Only the budget screen offers extra time.
  var more = null;
  if (!bedtime) {
    more = document.createElement("button");
    more.className = "alldone__btn";
    more.textContent = mobileLayout() ? "Grown-up: " + extraTimeLabel() : "Grown-up: more time";
    more.addEventListener("click", openOverride);
    card.appendChild(more);
  }

  allDoneEl.appendChild(card);
  // Take focus off the screen below, also when the card has no button.
  card.tabIndex = -1;
  (more || card).focus();
}
function hideAllDone() {
  limitReason = null;
  document.getElementById("app").classList.remove("at-limit");
  allDoneEl.classList.add("hidden");
  allDoneEl.innerHTML = "";
  disarmExit();
  if (started) {
    maybeOnboard();
    restoreHome();
  }
}
function isAllDoneOpen() { return !allDoneEl.classList.contains("hidden"); }
function isStillWatchingOpen() { var sw = document.getElementById("stillwatching"); return !!(sw && !sw.classList.contains("hidden")); }
function closeStillWatching() { var sw = document.getElementById("stillwatching"); if (sw) sw.classList.add("hidden"); if (swGraceTimer) { clearTimeout(swGraceTimer); swGraceTimer = null; } stillWatching.reset(); }

function openOverride(retryCount) {
  disarmExit();
  buildMathGate({
    container: allDoneEl,
    title: mobileLayout() ? extraTimeLabel() + "?" : "Need a break?",
    showCloseBtn: mobileLayout(),
    onClose: function () { showAllDone(limitReason); },
    retryCount: typeof retryCount === "number" ? retryCount : 0,
    onSuccess: function () {
      const now = new Date();
      usage = grantOverride(resetIfNewDay(usage, now), currentConfig(), now);
      saveUsage();
      warnedToday = false;
      checkLimits();
    },
    onRetry: openOverride
  });
}

// Check immediately without charging an extra tick on launch, save or resume.
function checkLimits(tick) {
  const now = new Date();
  const cfg = currentConfig();
  const today = resetIfNewDay(usage, now);
  if (today !== usage) warnedToday = false;
  usage = today;
  if (tick === true) accrue(usage, TICK_MIN);
  if (usage.overrideUntil && usage.overrideUntil <= now.getTime()) delete usage.overrideUntil;
  saveUsage();
  updateTimeRemaining();
  clearTimeout(deadlineTimer);
  const verdict = evaluate(cfg, usage, now);
  if (verdict.blocked) {
    if (!isAllDoneOpen() || limitReason !== verdict.reason) showAllDone(verdict.reason);
    return false;
  }
  if (isAllDoneOpen()) hideAllDone();
  // The last fraction of a tick must not extend an override or bedtime.
  // Wake at the first of grant end and bedtime.
  let deadline = usage.overrideUntil || 0;
  if (cfg.bedtimeEnabled !== false) {
    const parts = cfg.bedtime.split(":");
    const bed = new Date(now).setHours(Number(parts[0]), Number(parts[1]), 0, 0);
    if (!deadline || bed < deadline) deadline = bed;
  }
  if (deadline > now.getTime()) deadlineTimer = setTimeout(checkLimits, deadline - now.getTime());
  const remaining = minutesUntilLimit(cfg, usage, now);
  if (remaining > 1) warnedToday = false;
  if (!warnedToday && remaining <= 1) {
    warnedToday = true;
    showToast("1 minute left", 4000);
  }
  return true;
}

var stillWatching = createStillWatching({ n: 3, onPrompt: onStillWatchingPrompt });

function onStillWatchingPrompt() {
  if (!isPlayerOpen() || isAllDoneOpen()) return;
  pausePlayer();
  var sw = document.getElementById("stillwatching");
  if (!sw) {
    sw = document.createElement("div");
    sw.id = "stillwatching";
    sw.className = "stillwatching hidden";
    document.getElementById("app").appendChild(sw);
  }
  sw.innerHTML = "";
  var t = document.createElement("div");
  t.className = "alldone__title";
  t.textContent = "Still watching?";
  sw.appendChild(t);
  var keep = document.createElement("button");
  keep.className = "alldone__btn";
  keep.textContent = "Keep watching";
  keep.addEventListener("click", function () {
    if (!checkLimits()) return;
    if (swGraceTimer) { clearTimeout(swGraceTimer); swGraceTimer = null; }
    sw.classList.add("hidden");
    stillWatching.reset();
    playPlayer();
  });
  sw.appendChild(keep);
  if (mobileLayout()) {
    const stop = document.createElement("button");
    stop.className = "alldone__btn stillwatching__stop";
    stop.textContent = "Stop watching";
    stop.addEventListener("click", function () {
      closeStillWatching();
      closePlayerToReturn();
    });
    sw.appendChild(stop);
  }
  sw.classList.remove("hidden");
  keep.focus();
  if (swGraceTimer) clearTimeout(swGraceTimer);
  swGraceTimer = setTimeout(function () {
    sw.classList.add("hidden");
    stillWatching.reset();
    if (isPlayerOpen()) stopPlayer();
    returnFromPlayer();
    swGraceTimer = null;
  }, GRACE_MS);
}

// Find the per-channel pool (array of video objects) that contains videoId.
function poolContaining(pools, videoId) {
  for (var i = 0; i < pools.length; i++) {
    var p = pools[i] || [];
    for (var j = 0; j < p.length; j++) {
      if (p[j] && p[j].id === videoId) return p;
    }
  }
  return [];
}

// Map an ordered list of video ids to {id,title,thumbnail} using the pool's
// metadata, preserving order (parallel to the playlist passed to openPlayer).
function upNextFromPool(poolVideos, ids) {
  var byId = {};
  (poolVideos || []).forEach(function (v) { if (v && v.id) byId[v.id] = v; });
  return (ids || []).map(function (id) {
    var v = byId[id];
    if (v) return { id: v.id, title: v.title, thumbnail: v.thumbnail };
    return { id: id };
  });
}

// Video ids the crawl removed for their language (from /api/feed). Favorites
// and Continue watching keep their own copy of a video, so filter them too.
// null = not read yet; the first use reads the list stored on the device, so
// the filter also works before the first feed load and when a load fails.
let languageBlockedIds = null;
// Same idea for the family's keywords: ids the server hid (it also matched
// the description and tags), and a title check for rows saved before the list
// changed. The compiled list is kept until the list changes.
let keywordBlockedIds = null;
let keywordRe = { key: null, re: null };
function familyKeywordRe(storage) {
  const list = loadKeywords(storage) || DEFAULT_KEYWORDS;
  const key = JSON.stringify(list);
  if (keywordRe.key !== key) keywordRe = { key: key, re: compileKeywords(list) };
  return keywordRe.re;
}

function childFilter() {
  const storage = window.localStorage;
  if (languageBlockedIds === null) languageBlockedIds = loadLanguageBlocked(storage);
  if (keywordBlockedIds === null) keywordBlockedIds = loadKeywordBlocked(storage);
  const allowed = videoAllowed(effectiveChannels(bakedChannels, storage), loadBlockedVideos(storage),
    languageBlockedIds.concat(keywordBlockedIds, loadRefused(storage, Date.now())));
  const re = familyKeywordRe(storage);
  return function (video) {
    return allowed(video) && !isShort(video) && !(re && keywordMatches(re, video.title));
  };
}

function visiblePools(allowed) {
  return rawFeedPools.map(function (pool) {
    return pool.filter(allowed);
  }).filter(function (pool) { return pool.length > 0; });
}

function onSelect(video, kind) {
  if (activeSurface() || !video) return;
  const entry = kind === "continue" && getProgress(window.localStorage, video.id);
  const offset = isInterrupted(entry) ? entry.positionSeconds : 0;
  startVideo(video, "feed", offset);
}

// Channels whose playlist YouTube refused: their videos play one by one.
let soloChannels = {};
// Refused videos in a row. A video that plays sets it back to 0.
let refusedInRow = 0;
// A video was hidden while the player was open: draw Home again on return.
let refusedDirty = false;

// auto: "" = the child picked the video, "ended" = the video before it ended
// (one-by-one play), "skip" = the video before it was refused.
function startVideo(video, source, offset, auto) {
  if (!checkLimits()) return;
  const allowed = childFilter();
  if (!allowed(video)) {
    if (isPlayerOpen()) closePlayerToReturn();
    if (isBrowseOpen()) renderPicker();
    rerenderFeedFromCache();
    return;
  }
  const pool = source === "browse"
    ? channelVideos(feedPools, video.channelId, []).filter(allowed)
    : poolContaining(feedPools, video.id).filter(allowed);
  const ids = channelPlaylist([pool], video.id);
  const videos = new Map(pool.concat([video]).map(function (v) { return [v.id, v]; }));
  const upNext = upNextFromPool(pool, ids);
  const solo = !!soloChannels[video.channelId];
  const listIds = solo ? [video.id] : ids;
  let countAdvance = auto === "ended";
  playerReturn = source;
  if (!auto) {
    stillWatching.onManualPick();
    refusedInRow = 0;
  }
  playerVideos = videos;
  openPlayer(playerEl, video.id, listIds, {
    startSeconds: offset,
    video: { id: video.id, title: video.title, thumbnail: video.thumbnail },
    canPlay: function (id) { return videos.has(id) && childFilter()(videos.get(id)); },
    upNext: upNext,
    onAdvance: stillWatching.onAdvance,
    onPlaying: function () {
      refusedInRow = 0;
      // One-by-one play: count the move to this video as an auto-advance.
      if (countAdvance) { countAdvance = false; stillWatching.onAdvance(); }
    },
    onClose: closePlayerToReturn,
    onProgress: saveSnapshot,
    onVideoEnd: function (id) {
      const ended = videos.get(id);
      if (ended) recordProgress(window.localStorage, ended, ended.durationSeconds || 0, Date.now(), { finished: true });
      // Without a playlist YouTube does not move on: the app opens the next video.
      if (listIds.length <= 1) {
        const next = nextUpItem(upNext, id);
        if (next && videos.get(next.id)) startVideo(videos.get(next.id), source, 0, "ended");
      }
    },
    onError: function (id, snapshot, info) {
      const why = (info && info.reason) || "unknown";
      // The anonymous count gets the reason code only, no video ID.
      reportError("player_" + why, "player");
      const retryVideo = videos.get(id) || video;
      const retryOffset = snapshot && snapshot.videoId === retryVideo.id ? snapshot.positionSeconds :
        (retryVideo.id === video.id ? offset : 0);
      const step = refusalStep(why, listIds.length > 1, refusedInRow);
      if (step === "solo") {
        // One private video in a playlist makes YouTube refuse the whole
        // list. Open the same video alone, with no message.
        soloChannels[retryVideo.channelId] = true;
        startVideo(retryVideo, source, retryOffset, auto || "skip");
        return;
      }
      let canRetry = true;
      if (isRefusal(why)) {
        // Refused alone: hide it on this device for 24 hours. The channel's
        // playlist gets a new try without this video.
        markRefused(window.localStorage, retryVideo.id, Date.now());
        refusedInRow += 1;
        refusedDirty = true;
        canRetry = false;
        delete soloChannels[retryVideo.channelId];
        const next = step === "skip" ? nextUpItem(upNext, retryVideo.id) : null;
        const nextVideo = next && videos.get(next.id);
        if (nextVideo && childFilter()(nextVideo)) {
          startVideo(nextVideo, source, 0, auto || "skip");
          return;
        }
      }
      closeStillWatching();
      failedAttempts = failedVideoId === retryVideo.id ? failedAttempts + 1 : 1;
      failedVideoId = retryVideo.id;
      const failure = {
        reason: why,
        stage: info && info.stage,
        lastState: info && info.lastState,
        elapsedMs: info && info.elapsedMs,
        attempts: failedAttempts,
        videoId: retryVideo.id,
        title: retryVideo.title,
        channelId: retryVideo.channelId,
        channelName: retryVideo.channelName,
        positionSeconds: snapshot && snapshot.positionSeconds
      };
      showPlaybackError(canRetry ? function () { startVideo(retryVideo, source, retryOffset); } : null, failure);
    }
  });
}

// Failed starts of the same video in a row, for a sent report.
let failedVideoId = "";
let failedAttempts = 0;

function showPlaybackError(retry, failure) {
  playerEl.innerHTML = "";
  const panel = document.createElement("div");
  panel.className = "playback-error";
  panel.setAttribute("role", "alertdialog");
  panel.setAttribute("aria-label", "Video unavailable");
  const title = document.createElement("h2");
  title.textContent = "This video couldn't play";
  panel.appendChild(title);
  const actions = document.createElement("div");
  actions.className = "playback-error__actions";
  panel.appendChild(actions);
  function add(label, action) {
    const button = document.createElement("button");
    button.textContent = label;
    button.addEventListener("click", action);
    actions.appendChild(button);
  }
  if (retry) add("Retry", retry);
  if (failure) add("Send report", function (e) { sendReportFrom(e.currentTarget, "playback", failure, ""); });
  add("Back", closePlayerToReturn);
  playerEl.appendChild(panel);
  actions.firstChild.focus();
}

function browseChannelName(channelId) {
  var list = browsableChannels(feedPools, []);
  for (var i = 0; i < list.length; i++) {
    if (list[i].channelId === channelId) return list[i].channelName;
  }
  return channelId;
}

function pickerCards() {
  if (!browseEl) return [];
  return Array.prototype.slice.call(browseEl.querySelectorAll(".browse__card"));
}

function navigatePicker(key) {
  var cards = pickerCards();
  var columns = browseColumns();
  if (!cards.length) return;
  var cur = cards.indexOf(document.activeElement);
  if (cur === -1) cur = 0;
  var next = cur;
  if (key === "ArrowLeft") next = cur - 1;
  if (key === "ArrowRight") next = cur + 1;
  if (key === "ArrowUp") next = cur - columns;
  if (key === "ArrowDown") next = cur + columns;
  if (next < 0 || next >= cards.length) return;
  cards[next].focus();
}

function addBrowseClose() {
  if (!browseEl) return;
  var b = document.createElement("button");
  b.className = "closebtn";
  b.setAttribute("aria-label", "Close");
  b.textContent = "✕";
  b.addEventListener("click", browseBack);
  browseEl.appendChild(b);
}

function showBrowseEmpty(text) {
  var empty = document.createElement("p");
  empty.className = "browse__empty";
  empty.tabIndex = -1;
  empty.textContent = text;
  browseEl.appendChild(empty);
  if (activeSurface() === browseEl) empty.focus();
}

function browseBack() {
  if (browseView === "grid") { renderPicker(); }
  else { closeBrowse(); setActiveTab("home"); restoreHome(channelsBtn); }
}

function renderPicker() {
  if (!browseEl) return;
  var previousChannel = browseChannelId;
  browseView = "picker";
  browseChannelId = null;
  if (browseGrid) browseGrid.dispose();
  browseGrid = null;
  browseEl.innerHTML = "";
  var head = document.createElement("div");
  head.className = "browse__head";
  head.textContent = "Pick a channel";
  browseEl.appendChild(head);
  addBrowseClose();
  var channels = browsableChannels(visiblePools(childFilter()), []);
  if (!channels.length) {
    showBrowseEmpty("No channels yet — open ⚙ Parents to add channels.");
    return;
  }
  var grid = document.createElement("div");
  grid.className = "browse__picker";
  channels.forEach(function (ch) {
    var card = document.createElement("div");
    card.className = "browse__card";
    card.tabIndex = 0;
    card.dataset.channelId = ch.channelId;
    var img = document.createElement("img");
    img.className = "browse__cardthumb";
    img.setAttribute("alt", "");
    img.loading = "lazy";
    if (ch.thumbnail) img.src = ch.thumbnail;
    if (isLetterboxed(ch.thumbnail)) {
      // Crop the black bars of a 4:3 thumbnail.
      var crop = document.createElement("div");
      crop.className = "browse__cardcrop";
      img.classList.add("thumb--sd");
      crop.appendChild(img);
      card.appendChild(crop);
    } else card.appendChild(img);
    var name = document.createElement("div");
    name.className = "browse__cardname";
    name.textContent = ch.channelName;
    card.appendChild(name);
    var open = function () { openChannelGrid(ch.channelId); };
    card.addEventListener("click", open);
    card.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); open(); }
    });
    grid.appendChild(card);
  });
  browseEl.appendChild(grid);
  setTimeout(function () {
    if (activeSurface() !== browseEl || browseView !== "picker") return;
    const cards = pickerCards();
    const selected = cards.find(function (c) { return c.dataset.channelId === previousChannel; });
    if (cards.length) (selected || cards[0]).focus();
  }, 0);
}

function openChannelGrid(channelId) {
  if (!browseEl) return;
  browseView = "grid";
  browseChannelId = channelId;
  browseEl.innerHTML = "";
  var head = document.createElement("div");
  head.className = "browse__head";
  head.textContent = browseChannelName(channelId);
  browseEl.appendChild(head);
  addBrowseClose();
  var videos = channelVideos(visiblePools(childFilter()), channelId, []);
  if (!videos.length) {
    showBrowseEmpty("No videos to show here.");
    return;
  }
  var gridEl = document.createElement("div");
  gridEl.className = "feed"; // reuse the feed grid + sentinel styling
  browseEl.appendChild(gridEl);
  browseGrid = createAppendFeed(gridEl, {
    columns: browseColumns(),
    batchSize: 24,
    onSelect: onBrowseSelect
  });
  browseGrid.setVideos(videos);
  browseGrid.focusFirst();
}

function onBrowseSelect(video) {
  if (activeSurface() === browseEl && video) startVideo(video, "browse", 0);
}

function openBrowse() {
  if (!browseEl || activeSurface()) return;
  disarmExit();
  browseEl.classList.remove("hidden");
  renderPicker();
}

function closeBrowse() {
  if (!browseEl) return;
  browseView = null;
  browseChannelId = null;
  if (browseGrid) browseGrid.dispose();
  browseGrid = null;
  playerReturn = "feed";
  browseEl.innerHTML = "";
  browseEl.classList.add("hidden");
}

// Return focus after the player closes, to whichever surface launched it.
function returnFromPlayer() {
  if (playerReturn === "browse" && browseGrid) {
    playerReturn = "feed";
    browseGrid.refocus();
  } else {
    playerReturn = "feed";
    restoreHome();
  }
}

let playerVideos = new Map();
function saveSnapshot(snapshot) {
  const video = snapshot && playerVideos.get(snapshot.videoId);
  if (!video || snapshot.positionSeconds <= 0) return;
  const duration = snapshot.durationSeconds || video.durationSeconds;
  const saved = Object.assign({}, video, { durationSeconds: duration });
  delete saved.__progress;
  recordProgress(window.localStorage, saved, snapshot.positionSeconds, Date.now(),
    { finished: reachedEnd(snapshot.positionSeconds, duration) });
}

function stopPlayer() {
  saveSnapshot(getPlaybackSnapshot());
  playerVideos.clear();
  closePlayer(playerEl);
  if (feedEl.querySelector(".home-section")) {
    sfeed.updateContinue(continueSection(childFilter()));
  }
}

function closePlayerToReturn() {
  stopPlayer();
  if (refusedDirty) {
    refusedDirty = false;
    rerenderFeedFromCache();
  }
  returnFromPlayer();
}

function currentVisibleVideo() {
  if (!quickBlockState || !quickBlockState.video || !quickBlockState.video.id) return null;
  var videoId = quickBlockState.video.id;
  for (var i = 0; i < feedPools.length; i++) {
    var pool = feedPools[i] || [];
    for (var j = 0; j < pool.length; j++) {
      if (pool[j] && pool[j].id === videoId) return pool[j];
    }
  }
  return quickBlockState.video;
}

function quickBlockButtons() {
  if (!quickBlockEl) return [];
  return Array.prototype.slice.call(quickBlockEl.querySelectorAll(".quick-block__btn"));
}

function focusQuickBlock(index) {
  var buttons = quickBlockButtons();
  if (!buttons.length) return;
  var at = index;
  if (at < 0) at = 0;
  if (at >= buttons.length) at = buttons.length - 1;
  buttons[at].focus();
}

function closeQuickBlock() {
  if (!quickBlockEl) return;
  quickBlockState = null;
  quickBlockEl.innerHTML = "";
  quickBlockEl.classList.add("hidden");
}

function cancelQuickBlock() {
  closeQuickBlock();
  sfeed.refocus();
}

function renderQuickBlock(title, body, buttons) {
  if (!quickBlockEl) return;
  quickBlockEl.innerHTML = "";
  var panel = document.createElement("div");
  panel.className = "quick-block__panel";
  var heading = document.createElement("h2");
  heading.className = "quick-block__title";
  heading.textContent = title;
  panel.appendChild(heading);
  if (body) panel.appendChild(body);
  var menu = document.createElement("div");
  menu.className = "quick-block__menu" + (buttons.length > 4 ? " quick-block__menu--wide" : "");
  for (var i = 0; i < buttons.length; i++) {
    menu.appendChild(buttons[i]);
  }
  panel.appendChild(menu);
  quickBlockEl.appendChild(panel);
  quickBlockEl.classList.remove("hidden");
  focusQuickBlock(0);
}

function quickBlockButton(label, handler) {
  var btn = document.createElement("button");
  btn.className = "quick-block__btn";
  btn.textContent = label;
  btn.addEventListener("click", handler);
  return btn;
}

function rerenderFeedFromCache(shuffle) {
  hideMessage();
  if (!rawFeedPools.length) {
    feedEl.innerHTML = "";
    feedPools = [];
    showMessage("No videos to show yet.");
    if (parentsBtn && !activeSurface()) parentsBtn.focus();
    return;
  }
  const allowed = childFilter();
  feedPools = visiblePools(allowed);
  const filtered = feedPools.map(function (videos) {
    return { channelId: videos[0].channelId, channelName: videos[0].channelName, videos: videos };
  });
  if (!feedPools.length) {
    feedEl.innerHTML = "";
    showMessage(rawFeedPools.length ? "No unblocked videos yet." : "No videos to show yet.");
    if (parentsBtn && !activeSurface()) parentsBtn.focus();
    return;
  }
  feedEl.classList.add("feed--sections");
  sfeed.setSections(buildHomeSections(filtered, allowed, shuffle));
  if (shuffle && !activeSurface()) sfeed.focusFirst();
  else if (!document.activeElement.closest(".topbar, #tabbar")) restoreHome();
}

// Build the home sections: Continue Watching → Popular → one row per channel.
let popularOrder = [];
function continueSection(allowed) {
  const videos = listInterrupted(window.localStorage)
    .filter(function (entry) { return allowed(entry.video); })
    .slice(0, 5)
    .map(function (entry) {
      const duration = entry.video.durationSeconds;
      return Object.assign({}, entry.video, { __progress: duration ? entry.positionSeconds / duration : 0 });
    });
  return { key: "continue", title: "Continue watching", kind: "continue", videos: videos };
}

function buildHomeSections(filtered, allowed, shuffle) {
  const sections = [];
  const interrupted = continueSection(allowed);
  if (interrupted.videos.length) sections.push(interrupted);
  const favs = listSaved(window.localStorage).filter(allowed).slice(0, 18);
  if (favs.length) sections.push({ key: "favorites", title: "Favorites", videos: favs });

  // Popular — the weighted-by-views mix across all channels, shown as a
  // multi-row grid (more browse density + vertical scroll) above the rows.
  // Keep the visible order on return. Refresh explicitly asks for a new mix.
  var popular = buildFeed(feedPools, { limit: 36 });
  if (!shuffle && popularOrder.length) {
    const available = new Map();
    feedPools.forEach(function (pool) { pool.forEach(function (v) { available.set(v.id, v); }); });
    const previous = popularOrder.map(function (id) { return available.get(id); }).filter(Boolean);
    popular = previous.concat(popular.filter(function (v) { return popularOrder.indexOf(v.id) < 0; })).slice(0, 36);
  }
  popularOrder = popular.map(function (v) { return v.id; });
  if (popular.length) sections.push({ key: "popular", title: "Popular", layout: "grid", cap: 36, videos: popular });

  // One row per channel (newest/popular order from the pool).
  filtered.forEach(function (pool) {
    if (pool && pool.videos && pool.videos.length) {
      sections.push({ key: pool.channelId, title: pool.channelName || "Channel", kind: "channel", videos: pool.videos });
    }
  });
  return sections;
}

function persistStateSoon() {
  persistChannels();
}

function applyQuickBlock(mode, video) {
  var liveVideo = video || currentVisibleVideo();
  if (!liveVideo) { closeQuickBlock(); return; }
  if (isPlayerOpen()) stopPlayer();
  if (mode === "video") {
    if (!findBlockedVideo(loadBlockedVideos(window.localStorage), liveVideo.id)) {
      blockVideo(window.localStorage, liveVideo);
    }
  } else if (mode === "channel" && liveVideo.channelId) {
    hideChannel(window.localStorage, liveVideo.channelId);
  }
  persistStateSoon();
  closeQuickBlock();
  rerenderFeedFromCache();
}

function openQuickBlockConfirm(mode, video) {
  var liveVideo = video || currentVisibleVideo();
  if (!liveVideo) { closeQuickBlock(); return; }
  quickBlockState = { mode: mode, video: liveVideo };
  var body = document.createElement("div");
  body.className = "quick-block__confirm";
  var prompt = document.createElement("p");
  prompt.className = "quick-block__copy";
  prompt.textContent = mode === "channel" ? "Block all videos from this channel?" : "Block this video?";
  body.appendChild(prompt);
  var meta = document.createElement("div");
  meta.className = "quick-block__meta";
  meta.textContent = mode === "channel" ? liveVideo.channelName : liveVideo.title;
  body.appendChild(meta);
  renderQuickBlock("Quick block", body, [
    quickBlockButton("Confirm", function () { applyQuickBlock(mode, liveVideo); }),
    quickBlockButton("Cancel", cancelQuickBlock)
  ]);
}

// Suppress the WebView's image menu without cancelling touch scrolling.
document.addEventListener("contextmenu", function (event) {
  if (mobileLayout() && event.target.closest(".tile, .quick-block")) event.preventDefault();
});

function openQuickBlockMenu(video) {
  if (activeSurface() || !video || !video.id || !quickBlockEl) return;
  quickBlockState = { mode: "menu", video: video };
  var body = document.createElement("div");
  body.className = "quick-block__confirm";
  var meta = document.createElement("div");
  meta.className = "quick-block__meta";
  meta.textContent = video.title;
  body.appendChild(meta);
  var savedNow = isSaved(window.localStorage, video.id);
  var actions = [
    quickBlockButton(savedNow ? "♥ Remove from favorites" : "♡ Save to favorites", function () {
      var nowSaved = toggleSaved(window.localStorage, video, Date.now());
      cancelQuickBlock();
      showToast(nowSaved ? "Saved to favorites" : "Removed from favorites");
      if (rawFeedPools.length) rerenderFeedFromCache();
    })
  ];
  // Only a video that sits in Continue watching (stopped partway) gets this.
  if (isInterrupted(getProgress(window.localStorage, video.id))) {
    actions.push(quickBlockButton("Remove from Continue watching", function () {
      removeProgress(window.localStorage, video.id);
      cancelQuickBlock();
      showToast("Removed from Continue watching");
      if (rawFeedPools.length) rerenderFeedFromCache();
    }));
  }
  actions.push(
    quickBlockButton("Block this video", function () { openQuickBlockConfirm("video", video); }),
    quickBlockButton("Block this channel", function () { openQuickBlockConfirm("channel", video); }),
    quickBlockButton("Cancel", cancelQuickBlock)
  );
  renderQuickBlock("Quick actions", body, actions);
}

function exitApp() {
  // Tizen Web Device API closes the app; window.close() is a fallback. Guarded
  // so it's a harmless no-op in a desktop browser.
  try {
    if (window.tizen && window.tizen.application && tizen.application.getCurrentApplication) {
      tizen.application.getCurrentApplication().exit();
      return;
    }
  } catch (e) { /* fall through */ }
  try { window.close(); } catch (e2) { /* nothing to exit */ }
}

// Double-press Back to exit (avoids accidental closes). First Back at the root
// arms a 2s window and shows a toast; a second Back within it exits.
let backArmed = false;
let backTimer = null;
// One shared hide timer: every toast hides itself, and a newer toast resets
// the timer so an older one cannot hide it early.
const TOAST_MS = 2500;
let toastTimer = null;
function showToast(text, ms) {
  let t = document.getElementById("toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    t.className = "toast";
    document.body.appendChild(t);
  }
  t.textContent = text;
  t.classList.add("toast--show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms > 0 ? ms : TOAST_MS);
}
function hideToast() {
  if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
  const t = document.getElementById("toast");
  if (t) t.classList.remove("toast--show");
}
function requestExit() {
  if (backArmed) { backArmed = false; if (backTimer) clearTimeout(backTimer); hideToast(); exitApp(); return; }
  backArmed = true;
  showToast("Press Back again to exit", 2000);
  if (backTimer) clearTimeout(backTimer);
  backTimer = setTimeout(function () { backArmed = false; hideToast(); }, 2000);
}

function disarmExit() {
  if (!backArmed) return;
  clearTimeout(backTimer);
  backArmed = false;
  hideToast();
}

function activeSurface() {
  if (isAllDoneOpen()) return allDoneEl;
  if (onboarding && !onboarding.classList.contains("hidden")) return onboarding;
  if (isStillWatchingOpen()) return document.getElementById("stillwatching");
  if (isParentOpen()) return parentEl;
  if (isQuickBlockOpen()) return quickBlockEl;
  if (isPlayerOpen()) return playerEl;
  if (isBrowseOpen()) return browseEl;
  return null;
}

function restoreHome(target) {
  if (activeSurface()) return;
  if (target && target.isConnected && target.offsetParent !== null) { target.focus(); return; }
  const action = messageEl.querySelector("button");
  if (action) action.focus();
  else if (feedEl.querySelector(".tile")) sfeed.refocus();
  else if (parentsBtn) parentsBtn.focus();
}

function restoreModal(surface) {
  // Focus is already inside the surface: keep it. An element focused while the
  // window had no focus sends no focusin, so lastModalFocus can be stale; a
  // resume then moved the Parent Gate from the equation to the "1" key.
  const current = document.activeElement;
  if (current && current !== document.body && surface.contains(current)) return;
  const last = lastModalFocus;
  if (last && surface.contains(last) && !last.disabled && last.offsetParent !== null) {
    last.focus();
    return;
  }
  // The Parent Gate starts on its equation (no digit selected), then keys.
  const first = surface.querySelector(".parent__challenge[tabindex], .parent__key, .pdash__navitem.active") ||
    surface.querySelector("button:not(.closebtn), .tile, .browse__card") ||
    surface.querySelector(".alldone__card, .browse__empty");
  if (first) first.focus();
}

function ownFocus(e) {
  const surface = activeSurface();
  if (!surface || (surface === playerEl && !playerEl.querySelector(".playback-error"))) return;
  if (surface.contains(e.target)) lastModalFocus = e.target;
  else restoreModal(surface);
}

// Remote media keys, when the TV passes them to a hosted app: play/pause
// (10252), play (415), pause (19).
function isPlayPauseKey(e) {
  return e.key === "MediaPlayPause" || e.key === "MediaPlay" || e.key === "MediaPause" ||
    e.keyCode === 10252 || e.keyCode === 415 || e.keyCode === 19;
}

function handleKeydown(e) {
  if (blockedShown) return; // the blocked screen (js/blocked.js) owns the keys
  const surface = activeSurface();
  const back = e.key === "Backspace" || e.key === "Escape" ||
    e.key === "XF86Back" || e.keyCode === 10009;
  const arrow = arrowDirection(e);
  if (homeStarPending && arrow && !surface) {
    homeStarPending = false;
    feedEl.classList.add("star-settled");
  }
  if (!back) disarmExit();
  if (!started && !back) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  if (back) {
    if (e.keyCode !== 10009 && e.key === "Backspace" && e.target.tagName === "INPUT") return;
    e.preventDefault();
    if (e.repeat) return;
    if (surface === allDoneEl) {
      if (allDoneEl.querySelector(".parent__gate")) showAllDone(limitReason);
      else requestExit();
    } else if (surface === parentEl) closeParentAndRefresh();
    else if (surface === quickBlockEl) cancelQuickBlock();
    else if (surface === browseEl) browseBack();
    else if (surface === playerEl || isStillWatchingOpen()) {
      closeStillWatching();
      stopPlayer();
      returnFromPlayer();
    } else requestExit();
    return;
  }
  if ((surface === playerEl && playerEl.querySelector(".playback-error")) ||
      (isStillWatchingOpen() && surface.querySelector(".stillwatching__stop"))) {
    if (!surface.contains(document.activeElement)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      restoreModal(surface);
      return;
    }
    if (arrow) {
      e.preventDefault();
      const buttons = Array.prototype.slice.call(surface.querySelectorAll("button"));
      const forward = arrow === "ArrowRight" || arrow === "ArrowDown";
      const at = buttons.indexOf(document.activeElement);
      const next = Math.max(0, Math.min(buttons.length - 1, at + (forward ? 1 : -1)));
      if (buttons[next]) buttons[next].focus();
    }
    return;
  }
  if (surface === playerEl && !surface.contains(e.target) &&
      (arrow || e.key === "Enter" || isPlayPauseKey(e))) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if ((e.key === "Enter" || isPlayPauseKey(e)) && !e.repeat) togglePlayback();
    return;
  }
  if (surface && surface !== playerEl && !surface.contains(document.activeElement)) {
    if (arrow || e.key === "Enter") {
      e.preventDefault();
      e.stopImmediatePropagation();
      restoreModal(surface);
      return;
    }
  }
  if (surface === parentEl || surface === allDoneEl) {
    const gate = surface.querySelector(".parent__gate");
    if (gate && arrow) {
      e.preventDefault();
      moveKeypadFocus(gate, arrow);
      return;
    }
    if (surface === parentEl) return; // Dashboard owns spatial navigation.
  }
  if (surface === allDoneEl || surface === onboarding || isStillWatchingOpen()) {
    if (arrow) { e.preventDefault(); restoreModal(surface); }
    return;
  }
  if (isQuickBlockOpen()) {
    if (arrow) {
      e.preventDefault();
      var buttons = quickBlockButtons();
      if (!buttons.length) return;
      var current = buttons.indexOf(document.activeElement);
      if (current === -1) current = 0;
      if (arrow === "ArrowUp" || arrow === "ArrowLeft") focusQuickBlock(current - 1);
      else focusQuickBlock(current + 1);
    }
    return;
  }
  if (isBrowseOpen() && !isPlayerOpen()) {
    if (arrow) {
      e.preventDefault();
      if (browseView === "grid" && browseGrid) {
        browseGrid.handleArrow(arrow);
      } else if (browseView === "picker") {
        navigatePicker(arrow);
      }
    }
    return;
  }
  // Let the player and the parent overlay manage their own focus/keys.
  if (isPlayerOpen() || isParentOpen()) return;
  if (arrow) {
    e.preventDefault();
    const action = messageEl.querySelector("button");
    if (action && document.activeElement === action && arrow === "ArrowUp") {
      parentsBtn.focus();
      return;
    }
    // The header buttons (↻ Refresh, ⚙ Parents) live above the grid:
    // Left/Right move between them, Down drops into the feed, Up keeps them.
    var topbarBtns = [channelsBtn, refreshBtn, parentsBtn].filter(Boolean);
    if (topbarBtns.indexOf(document.activeElement) !== -1) {
      if (arrow === "ArrowDown") {
        if (action) action.focus();
        else sfeed.focusFirst();
        return;
      }
      var ti = topbarBtns.indexOf(document.activeElement);
      if (arrow === "ArrowLeft" && ti > 0) { topbarBtns[ti - 1].focus(); return; }
      if (arrow === "ArrowRight" && ti < topbarBtns.length - 1) { topbarBtns[ti + 1].focus(); return; }
      return;
    }
    const res = sfeed.handleArrow(arrow);
    if (res && res.exitTop && parentsBtn) { parentsBtn.focus(); }
    return;
  }
}

function closeParentAndRefresh() {
  const wasDashboard = !!parentEl.querySelector(".pdash");
  closeParent(parentEl);
  // Wait for a pending save (for example new keywords), so the server
  // filters the feed with the new settings.
  if (wasDashboard) lastSave.then(loadAndRenderFeed, loadAndRenderFeed);
  restoreHome(parentReturn);
}

function openParentScreen() {
  if (activeSurface()) return;
  disarmExit();
  parentReturn = document.activeElement.closest(".topbar button, #tabbar button, #message button") || parentsBtn;
  openParent(parentEl, {
    baked: bakedChannels,
    storage: window.localStorage,
    searchFn: function (q, onHidden) {
      return searchChannels(q, { fetchFn: function (url) { return apiRequest(url); }, onHidden: onHidden });
    },
    kidCheck: function (id) {
      return checkChannelKid(id, { fetchFn: function (url) { return apiRequest(url); } });
    },
    devices: {
      list: readDevices,
      refresh: function () { return loadRemote(apiRequest, rememberFamily).then(readDevices); },
      thisDevice: function () { return identity ? identity.deviceId : ""; },
      newCode: function () { return newJoinCode(apiRequest); },
      remove: function (id) {
        return removeDevice(id, apiRequest).then(function (r) {
          return loadRemote(apiRequest, rememberFamily).then(function () { return r; });
        });
      }
    },
    onClose: closeParentAndRefresh,
    onChannelsChanged: function () {}, // feed re-renders on close
    requestCrawl: function (id) {
      // Fire the background crawl; when it finishes (videos now cached), refresh
      // the feed so the new channel appears on its own. Skip if a video is open.
      // The server crawls only channels the family follows, so wait for the
      // save that the parent screen starts right after this call.
      return new Promise(function (r) { setTimeout(r, 0); })
        .then(function () { return lastSave; })
        .then(function () { return requestCrawl(id, apiRequest); })
        .then(function (ok) {
        if (ok && !isPlayerOpen()) { loadAndRenderFeed(); }
        return ok;
      });
    },
    suggested: suggestedChannels,
    onLimitsChanged: checkLimits,
    persist: persistChannels,
    sendFeedback: function (note) { return sendDiag("feedback", null, note); }
  });
}

// Signed request with a hard timeout, so a disconnected TV never waits forever.
// Every server call goes through here (see js/identity.js).
function apiRequest(url, options) {
  if (!signedFetch) return Promise.reject(new Error("no identity yet"));
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, 12000);
  return signedFetch(url, Object.assign({}, options, { signal: controller.signal }))
    .then(function (res) {
      if (res && res.status === 403) {
        res.clone().json().then(function (b) { if (isBlockedReply(403, b)) enterBlocked(b.review); }, function () {});
      }
      return res;
    })
    .finally(function () { clearTimeout(timer); });
}

// ---- blocked device -------------------------------------------------------------
// The admin can block a device (see api/admin.js). Then every call answers 403
// "blocked": show the blocked screen once and stop everything else.
let blockedShown = false;
function enterBlocked(review) {
  if (blockedShown) return;
  blockedShown = true;
  hideSplash();
  if (isPlayerOpen()) stopPlayer();
  const setupEl = document.getElementById("setup");
  if (setupEl) setupEl.classList.add("hidden");
  showBlocked({ root: document.getElementById("blocked"), review: review, sendReview: sendReview });
}

// Signed when the server knows this device; a device that was never enrolled
// (blocked by the network it uses) sends its ID instead.
function sendReview(message) {
  function result(res) {
    return res.json().then(function (b) { return { ok: !!res.ok, status: res.status, body: b }; }, function () {
      return { ok: !!res.ok, status: res.status, body: null };
    });
  }
  return apiRequest("/api/report?action=review", { method: "POST", body: { message: message } }).then(function (res) {
    if (res.status !== 401) return result(res);
    return fetch("/api/report?action=review", {
      method: "POST", headers: { "Content-Type": "text/plain" }, cache: "no-store",
      body: JSON.stringify({ deviceId: identity.deviceId, message: message })
    }).then(result);
  }).catch(function () { return { ok: false, status: 0, body: null }; });
}

// A sent report: one press sends the failure and device details
// (js/report.js buildDiag). The button shows the result in its own label, so
// focus stays on it on the TV.
function diagEnv() {
  const nav = typeof navigator !== "undefined" ? navigator : {};
  const conn = nav.connection || {};
  const scr = window.screen || {};
  let recent = [];
  try { recent = recentErrors(window.localStorage); } catch (e) { recent = []; }
  return {
    platform: platformOf(identity && identity.kind),
    version: APP_VERSION,
    userAgent: nav.userAgent || "",
    width: window.innerWidth, height: window.innerHeight,
    screenWidth: scr.width, screenHeight: scr.height,
    dpr: window.devicePixelRatio || 1,
    online: nav.onLine !== false,
    connection: conn.effectiveType || conn.type || "",
    screen: currentScreen(),
    recent: recent
  };
}
function sendDiag(kind, failure, note) {
  return apiRequest("/api/report?action=diag", { method: "POST", body: buildDiag(kind, diagEnv(), failure, note) })
    .then(function (res) { return { ok: !!res.ok, status: res.status }; },
      function () { return { ok: false, status: 0 }; });
}
function sendReportFrom(button, kind, failure, note) {
  const state = button.getAttribute("data-state");
  if (state === "busy" || state === "sent") return;
  button.setAttribute("data-state", "busy");
  button.textContent = "Sending…";
  sendDiag(kind, failure, note).then(function (r) {
    button.setAttribute("data-state", r.ok ? "sent" : "");
    button.textContent = r.ok ? "Report sent ✓"
      : r.status === 429 ? "Too many reports today" : "Not sent. Try again";
  });
}

// App error reports: error type only (js/report.js).
let reportError = function () { return false; };
function startErrorReports() {
  reportError = createReporter({
    send: function (body) { return apiRequest("/api/report", { method: "POST", body: body }); },
    platform: platformOf(identity && identity.kind),
    version: APP_VERSION,
    storage: window.localStorage
  });
  window.addEventListener("error", function () { reportError("js_error", currentScreen()); });
  window.addEventListener("unhandledrejection", function () { reportError("js_rejection", currentScreen()); });
}
function currentScreen() {
  if (isPlayerOpen()) return "player";
  if (isParentOpen()) return "parents";
  return "home";
}

// Keeps the family's device list for Parents → Devices.
function rememberFamily(reply) {
  try {
    window.localStorage.setItem(DEVICES_KEY, JSON.stringify({ devices: reply.devices || [], maxDevices: reply.maxDevices || 5 }));
    window.localStorage.setItem(ENROLLED_KEY, "1");
  } catch (e) { /* display only */ }
}

function readDevices() {
  try { const r = JSON.parse(window.localStorage.getItem(DEVICES_KEY) || "null"); if (r && Array.isArray(r.devices)) return r; } catch (e) { /* ignore */ }
  return { devices: [], maxDevices: 5 };
}

// Clears the cached settings of an earlier family before this device joins
// another one, so nothing from the old family is merged into the new one.
function forgetFamilyCache() {
  ["bobotv.added", "bobotv.hidden", "bobotv.blockedVideos", "bobotv.config", "bobotv.pendingHousehold", DEVICES_KEY, ENROLLED_KEY]
    .forEach(function (k) { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } });
}

// Makes sure this device belongs to a family. Shows the setup screen when the
// server does not know the device. Offline with an earlier family: carry on
// from the cached settings.
async function ensureFamily() {
  identity = await getIdentity(window);
  signedFetch = createSigner(identity, { win: window });
  const check = await checkFamily(apiRequest);
  if (check.ok) { rememberFamily(check.body); return; }
  if (isBlockedReply(check.status, check.body)) { enterBlocked(check.body.review); return new Promise(function () {}); }
  let enrolled = false;
  try { enrolled = window.localStorage.getItem(ENROLLED_KEY) === "1"; } catch (e) { enrolled = false; }
  if (check.status !== 401 && enrolled) return; // offline: use the cache
  const wasMember = enrolled;
  hideSplash();
  const name = defaultDeviceName(identity.kind, navigator.userAgent);
  const state = await runSetup({
    root: document.getElementById("setup"),
    notice: wasMember ? "This device was removed from its family. Join again with a code." : "",
    join: function (code) {
      return joinFamily(enrollmentBody(identity, { code: code, name: name })).then(function (r) {
        if (r.ok) forgetFamilyCache();
        if (isBlockedReply(r.status, r.body)) enterBlocked(r.body.review);
        return r;
      });
    },
    create: function () {
      return createFamily(enrollmentBody(identity, { name: name })).then(function (r) {
        if (isBlockedReply(r.status, r.body)) enterBlocked(r.body.review);
        return r;
      });
    }
  });
  rememberFamily(state);
}

// Favorites, progress and today's minutes live on the server under this
// device's ID. Pull once at launch, then push every 5 minutes and on hide.
let devicePushTimer = null;
async function startDeviceSync() {
  let changed = false;
  try {
    changed = await Promise.race([
      pullDeviceData(window.localStorage, function () { return loadDeviceData(apiRequest); }),
      new Promise(function (resolve) { setTimeout(function () { resolve(false); }, 4000); })
    ]);
  } catch (e) { changed = false; }
  pushDeviceNow(false);
  if (!devicePushTimer) devicePushTimer = setInterval(function () { pushDeviceNow(false); }, PUSH_EVERY_MS);
  return changed;
}
function pushDeviceNow(keepalive) {
  if (!signedFetch) return Promise.resolve(false);
  return pushDeviceData(window.localStorage, function (data, k) { return saveDeviceData(data, apiRequest, k); }, Date.now(), keepalive)
    .catch(function () { return false; });
}

// Recheck an already visible playlist or picker if another tab or a retry
// changes what this household permits. Do not expose cached covers underneath.
function refreshPermissions() {
  const allowed = childFilter();
  if (isPlayerOpen() && Array.from(playerVideos.values()).some(function (v) { return !allowed(v); })) {
    closeStillWatching();
    stopPlayer();
  }
  if (quickBlockState && !allowed(quickBlockState.video)) closeQuickBlock();
  if (isBrowseOpen() && !isPlayerOpen()) renderPicker();
  if (rawFeedPools.length) rerenderFeedFromCache();
}

let lastSave = Promise.resolve(true);
function persistChannels() {
  lastSave = household.persist().then(function (ok) {
    if (!ok) showSyncFailure();
    return ok;
  });
  return lastSave;
}

function showSyncFailure() {
  if (isAllDoneOpen()) return;
  showToast("Saved on this device. Sync failed. Will retry.", 5000);
}

async function syncFromRemote() {
  const pending = household.pending();
  let ok = false;
  try { ok = await household.reconcile(); }
  catch (err) { console.warn("Household sync unavailable. Keeping cached settings."); }
  checkLimits();
  if (!ok && household.pending()) showSyncFailure();
  if (started && pending && ok) refreshPermissions();
  if (pending && ok) {
    const status = parentEl.querySelector(".parent__limits .parent__status");
    if (status) status.textContent = "Saved.";
  }
}

// Re-render the displayed feed from the cached pools with a fresh weighted
// shuffle — popular-leaning but newly randomized. No API calls (instant).
function refreshFeed() {
  if (!rawFeedPools.length) return;
  rerenderFeedFromCache(true);
}

// --- Bottom tab bar (mobile nav shell) — reuses the existing destinations. ---
function setActiveTab(name) {
  var bar = document.getElementById("tabbar");
  if (!bar) return;
  var items = bar.querySelectorAll(".tabbar__item");
  for (var i = 0; i < items.length; i++) {
    items[i].classList.toggle("is-active", items[i].getAttribute("data-nav") === name);
  }
}
function goHome() {
  if (isBrowseOpen()) closeBrowse();
  if (isParentOpen()) closeParent(parentEl);
  if (isPlayerOpen()) stopPlayer();
  feedEl.scrollTop = 0;
  sfeed.focusFirst();
}
function wireTabbar() {
  var bar = document.getElementById("tabbar");
  if (!bar) return;
  bar.addEventListener("click", function (e) {
    var btn = e.target && e.target.closest ? e.target.closest(".tabbar__item") : null;
    if (!btn) return;
    var nav = btn.getAttribute("data-nav");
    if (nav === "home") { setActiveTab("home"); goHome(); }
    else if (nav === "browse") { setActiveTab("browse"); openBrowse(); }
    else if (nav === "refresh") { setActiveTab("home"); refreshFeed(); }
    else if (nav === "parents") { openParentScreen(); }
  });
}

async function loadAndRenderFeed() {
  const request = ++feedRequest;
  hideMessage();
  showFeedLoader(feedEl);
  try {
    const channels = effectiveChannels(bakedChannels, window.localStorage);
    if (!channels.length) {
      feedEl.innerHTML = ""; rawFeedPools = []; feedPools = [];
      showState({ icon: "tv", title: "No videos yet", hint: "Ask a grown-up to add some channels.", actionLabel: "Open Parents", onAction: openParentScreen });
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      feedEl.innerHTML = "";
      showState({ icon: "wifi", title: "You're offline", hint: "We can't reach the videos right now.", actionLabel: "Try again", onAction: loadAndRenderFeed });
      return;
    }
    const fetchFn = function (url) { return apiRequest(url); };
    var blockedByLanguage = [];
    var lists = null;
    var pools = await fetchFeed({ fetchFn: fetchFn, throwOnError: true,
      onLanguageBlocked: function (ids) { blockedByLanguage = ids; },
      onLists: function (l) { lists = l; } });
    if (request !== feedRequest) return;
    languageBlockedIds = blockedByLanguage;
    saveLanguageBlocked(window.localStorage, blockedByLanguage);
    if (lists) {
      keywordBlockedIds = lists.keywordBlocked;
      saveKeywordBlocked(window.localStorage, lists.keywordBlocked);
      saveNotForKids(window.localStorage, lists.notForKids);
    }
    // Drop Shorts / vertical mobile clips everywhere (feed + browse).
    rawFeedPools = (pools || []).map(function (pool) { return filterShorts(pool || []); });
    rerenderFeedFromCache();
  } catch (err) {
    if (request !== feedRequest) return;
    console.error(err);
    feedEl.innerHTML = "";
    if (blockedShown) return;
    if (typeof navigator !== "undefined" && navigator.onLine !== false) reportError("feed_failed", "home");
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      showState({ icon: "wifi", title: "You're offline", hint: "We can't reach the videos right now.", actionLabel: "Try again", onAction: loadAndRenderFeed });
    } else {
      showState({ icon: "sad", title: "Couldn't load videos", hint: "Something went wrong.", actionLabel: "Try again", onAction: loadAndRenderFeed });
    }
  }
}

// Native clicks cover remote OK, touch and mouse. Keep only one tap in flight.
let buttonMotion = null;
function showButtonPress(event) {
  const button = event.target.closest("button:enabled");
  if (!button || !window.matchMedia("(prefers-reduced-motion: no-preference)").matches) return;
  const refresh = button.matches("#refresh-btn, [data-nav=refresh]");
  const target = refresh ? button.querySelector("svg") : button;
  if (!target || !target.animate) return;
  if (buttonMotion) buttonMotion.cancel();
  const frames = refresh
    ? [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }]
    : [{ transform: "translateY(0)" }, { transform: "translateY(3px)", offset: 0.35 }, { transform: "translateY(0)" }];
  const motion = target.animate(frames, { duration: refresh ? 340 : 140, easing: "ease-out" });
  buttonMotion = motion;
  motion.onfinish = function () { if (buttonMotion === motion) buttonMotion = null; };
}

async function start() {
  try {
    bakedChannels = await (await fetch("config/channels.json")).json();
    try { suggestedChannels = await (await fetch("config/suggested.json")).json(); }
    catch (e) { suggestedChannels = []; }
  } catch (err) {
    console.error(err);
    bakedChannels = [];
  }
  // Join or start a family first (shows the setup screen on a new device),
  // then bring back this device's favorites, progress and today's minutes.
  await ensureFamily();
  startErrorReports();
  await startDeviceSync();
  usage = resetIfNewDay(loadUsage(), new Date());
  saveUsage();
  document.addEventListener("keydown", handleKeydown, true);
  document.addEventListener("click", showButtonPress, true);
  document.addEventListener("focusin", ownFocus);
  initFocusRing(document.getElementById("app"));
  document.addEventListener("focusout", function (event) {
    if (event.relatedTarget || !event.target.closest(".parent__gate")) return;
    // Clicking the keypad background or resuming the TV can blur a key.
    setTimeout(function () {
      const surface = activeSurface();
      if (surface && surface.querySelector(".parent__gate") && document.activeElement === document.body) {
        restoreModal(surface);
      }
    }, 0);
  });
  checkLimits();
  setInterval(function () { checkLimits(true); }, TICK_MS);
  function resume() {
    if (document.hidden) {
      // Home button, a call or the screen turning off: stop the video so it
      // never plays on unseen. The child presses play to continue.
      pausePlayer();
      saveSnapshot(getPlaybackSnapshot());
      pushDeviceNow(true);
      return;
    }
    checkLimits();
    const surface = activeSurface();
    if (surface && (surface !== playerEl || playerEl.querySelector(".playback-error"))) restoreModal(surface);
  }
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pagehide", function () { saveSnapshot(getPlaybackSnapshot()); pushDeviceNow(true); });
  window.addEventListener("pageshow", resume);
  window.addEventListener("focus", resume);
  if (parentsBtn) parentsBtn.addEventListener("click", openParentScreen);
  if (channelsBtn) channelsBtn.addEventListener("click", openBrowse);
  if (refreshBtn) refreshBtn.addEventListener("click", refreshFeed);
  wireTabbar();
  window.addEventListener("storage", function (event) {
    if (event.key === null || ["bobotv.added", "bobotv.hidden", "bobotv.blockedVideos"].includes(event.key)) {
      refreshPermissions();
    }
  });
  window.addEventListener("online", async function () {
    const retry = household.pending();
    if (retry || !rawFeedPools.length) await syncFromRemote();
    if (retry || !rawFeedPools.length || !messageEl.classList.contains("hidden")) loadAndRenderFeed();
  });
  // Give the household sync a short head start, so new limits usually apply
  // before the feed opens. Do not hold the remote for a slow network: open
  // from the cached settings and let the sync finish in the background.
  let late = false;
  const cached = JSON.stringify(readState(window.localStorage));
  const sync = syncFromRemote().then(function () {
    // Act only when a late sync changed what the household permits.
    if (!late || JSON.stringify(readState(window.localStorage)) === cached) return;
    // Home has no feed yet (a fresh install shows "No videos yet"), or shows
    // a message. A redraw of cached pools cannot help: load the feed.
    if (!rawFeedPools.length || !messageEl.classList.contains("hidden")) {
      return loadAndRenderFeed().then(function () {
        // The empty-state button is gone. Do not leave focus on nothing.
        const lost = !document.activeElement || document.activeElement === document.body;
        if (lost) restoreHome();
      });
    }
    refreshPermissions();
  });
  await Promise.race([sync, new Promise(function (resolve) { setTimeout(resolve, SYNC_WAIT_MS); })]);
  late = true;
  started = true;
  hideSplash();
  if (!isAllDoneOpen()) maybeOnboard();
  await loadAndRenderFeed();
}

function hideSplash() {
  var s = document.getElementById("splash");
  if (!s) return;
  s.classList.add("is-hidden");
  setTimeout(function () { s.style.display = "none"; }, 300);
}

// First-run intro (3 cards). Shown once; flag persisted per device.
function maybeOnboard() {
  var el = document.getElementById("onboarding");
  if (!el) return;
  var done;
  try { done = window.localStorage.getItem("bobotv.onboarded"); } catch (e) { done = "1"; }
  if (done) return;
  var SVG = {
    shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
    noads: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M5 5l14 14"/></svg>',
    clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
  };
  function item(icon, text) {
    var row = document.createElement("div"); row.className = "onboarding__item";
    var ic = document.createElement("span"); ic.className = "onboarding__icon"; ic.innerHTML = icon;
    var tx = document.createElement("span"); tx.className = "onboarding__text"; tx.textContent = text;
    row.appendChild(ic); row.appendChild(tx); return row;
  }
  el.innerHTML = "";
  var title = document.createElement("h1"); title.className = "onboarding__title"; title.textContent = "Welcome to Bobo TV"; el.appendChild(title);
  var list = document.createElement("div"); list.className = "onboarding__list";
  if (mobileLayout()) {
    list.appendChild(item(SVG.shield, "Grown-ups choose the channels."));
    list.appendChild(item(SVG.noads, "No video search."));
    list.appendChild(item(SVG.clock, "Time limits and bedtime."));
  } else {
    list.appendChild(item(SVG.shield, "Only channels a grown-up approves."));
    list.appendChild(item(SVG.noads, "No ads. No profiling. No surprises."));
    list.appendChild(item(SVG.clock, "Grown-ups set screen time and bedtime."));
  }
  el.appendChild(list);
  var cta = document.createElement("button"); cta.className = "bt-btn onboarding__cta"; cta.type = "button"; cta.textContent = "Get started";
  cta.addEventListener("click", function () {
    try { window.localStorage.setItem("bobotv.onboarded", "1"); } catch (e) { /* ignore */ }
    el.classList.add("hidden");
    if (feedEl.querySelector(".tile")) sfeed.focusFirst();
    else restoreHome();
  });
  el.appendChild(cta);
  el.classList.remove("hidden");
  cta.focus();
}

start();
