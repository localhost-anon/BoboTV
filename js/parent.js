// js/parent.js
import { effectiveChannels, addChannel, hideChannel, unhide, loadConfig, saveConfig, readState, loadBlockedVideos, unblockVideo, atChannelLimit, CHANNEL_LIMIT_TEXT,
  loadNotForKids, loadKeywords, saveKeywords } from "./store.js";
import { DEFAULT_KEYWORDS, cleanKeywords, MAX_KEYWORDS } from "./keywords.js";
import { defaultConfig, overrideRemaining } from "./limits.js";
import { arrowDirection, nextByDirection } from "./spatial.js";
import { filterSuggestions } from "./suggest.js";
import { searchErrorMessage, hiddenMessage, NOT_FOR_KIDS_MESSAGE } from "./search.js";
import { showLoading, hideLoading } from "./loading.js";
import { buildMathGate } from "./mathgate.js";
import { buildMinutesStepper, clampMinutes } from "./minutespicker.js";
import { buildTimePicker } from "./timepicker.js";

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

function readUsage(storage) {
  try { return JSON.parse(storage.getItem("bobotv.usage") || "{}") || {}; } catch (e) { return {}; }
}

// Minutes -> "H:MM" (e.g. 75 -> "1:15").
function fmtHM(mins) {
  var m = Math.max(0, Math.round(mins || 0));
  var h = Math.floor(m / 60);
  var r = m % 60;
  return h + ":" + (r < 10 ? "0" : "") + r;
}

var SVG_CHECK = '<svg viewBox="0 0 24 24" class="bt-icon"><path d="M5 12l4 4L19 7"></path></svg>';
var SVG_MOON = '<svg viewBox="0 0 24 24" class="bt-icon"><path d="M20 14.5A8 8 0 0 1 9.5 4a7 7 0 1 0 10.5 10.5z"></path></svg>';
var SVG_TIMER = '<svg viewBox="0 0 24 24" class="bt-icon"><circle cx="12" cy="13" r="8"></circle><path d="M12 13V9M9 2h6"></path></svg>';
var SVG_TV = '<svg viewBox="0 0 24 24" class="bt-icon"><rect x="3" y="5" width="18" height="13" rx="2"></rect><path d="M8 21h8"></path></svg>';

// A D-pad-focusable on/off switch (role=switch). Returns the element; calls
// onToggle(next) on activation. Pure visual state lives in the DOM/class.
function buildSwitch(checked, onToggle) {
  const sw = el("button", "bt-switch" + (checked ? " is-on" : ""));
  sw.setAttribute("role", "switch");
  sw.setAttribute("aria-label", "Enable bedtime");
  sw.setAttribute("aria-checked", checked ? "true" : "false");
  sw.appendChild(el("span", "bt-switch__knob"));
  sw.addEventListener("click", function () {
    var next = sw.getAttribute("aria-checked") !== "true";
    sw.setAttribute("aria-checked", next ? "true" : "false");
    if (next) sw.className = "bt-switch is-on"; else sw.className = "bt-switch";
    if (onToggle) onToggle(next);
  });
  return sw;
}

// Decorative bedtime ring: an SVG arc whose sweep tracks the set bedtime as a
// fraction of the 24h day, with a moon at the centre. SVG (not conic-gradient)
// so circles stay round on Chromium 76.
function buildBedtimeRing(bedtime) {
  var parts = String(bedtime || "20:00").split(":");
  var mins = (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
  var frac = Math.max(0.04, Math.min(1, mins / (24 * 60)));
  var R = 52;
  var C = 2 * Math.PI * R;
  var off = C * (1 - frac);
  const wrap = el("div", "pbed__ring");
  wrap.innerHTML =
    '<svg viewBox="0 0 120 120">' +
    '<circle cx="60" cy="60" r="52" class="pbed__ring-track"></circle>' +
    '<circle cx="60" cy="60" r="52" class="pbed__ring-arc" transform="rotate(-90 60 60)" ' +
    'stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"></circle>' +
    '</svg>' +
    '<span class="pbed__ring-moon">' + SVG_MOON + '</span>';
  return wrap;
}

// Parent dashboard Overview: screen time, library shortcut, channel stats, safety.
// `nav(tabName)` switches the dashboard tab (Manage Library -> Channels, edit -> Settings).
function buildOverview(container, opts, nav) {
  container.innerHTML = "";
  const ov = el("div", "parent__overview");
  container.appendChild(ov);

  const cfg = loadConfig(opts.storage) || defaultConfig();
  const usage = readUsage(opts.storage);
  const used = Math.round(usage.usedMin || 0);
  const total = cfg.budgetMin || defaultConfig().budgetMin;
  const left = Math.ceil(overrideRemaining(usage, new Date()) || Math.max(0, total - used));
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const approved = effectiveChannels(opts.baked, opts.storage).length;
  const hiddenN = (readState(opts.storage).hidden || []).length;
  const blockedN = loadBlockedVideos(opts.storage).length;

  // --- Top row: Screen Time + Manage Library (side by side) ---
  const topRow = el("div", "povw__row");
  ov.appendChild(topRow);

  // Screen Time card
  const cardTime = el("div", "pcard povw__time");
  topRow.appendChild(cardTime);
  const tHead = el("div", "pcard__head");
  const tHeadText = el("div");
  tHeadText.appendChild(el("h3", "parent__subtitle", "Screen Time Today"));
  tHeadText.appendChild(el("div", "pcard__sub", "Daily limit: " + fmtHM(cfg.budgetMin || 0)));
  tHead.appendChild(tHeadText);
  const tActions = el("div", "pcard__actions");
  const editBtn = el("button", "pcard__iconbtn");
  editBtn.setAttribute("aria-label", "Edit limits");
  editBtn.setAttribute("title", "Edit limits");
  editBtn.innerHTML = '<svg viewBox="0 0 24 24" class="bt-icon"><path d="M4 20h4L18 10l-4-4L4 16z"></path><path d="M13.5 6.5l4 4"></path></svg>';
  if (nav) editBtn.addEventListener("click", function () { nav("Settings"); });
  // Clear-watch-history is now a compact icon button here (was a text button in
  // the Safety & privacy card). Trash icon, one click, no confirm (as before).
  const clearBtn = el("button", "pcard__iconbtn");
  clearBtn.setAttribute("aria-label", "Clear watch history");
  clearBtn.setAttribute("title", "Clear watch history");
  clearBtn.innerHTML = '<svg viewBox="0 0 24 24" class="bt-icon"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M7 7l1 13h8l1-13"></path></svg>';
  tActions.appendChild(editBtn);
  clearBtn.appendChild(el("span", "history-label", "Clear watch history"));
  tActions.appendChild(clearBtn);
  tHead.appendChild(tActions);
  cardTime.appendChild(tHead);

  const bigRow = el("div", "povw__bigrow");
  const big = el("div", "povw__big");
  const bigUsed = el("span", "povw__big-used", fmtHM(used));
  big.appendChild(bigUsed);
  big.appendChild(el("span", "povw__big-total", " /" + fmtHM(total)));
  bigRow.appendChild(big);
  const leftPill = el("span", "povw__leftpill", left + " min left");
  bigRow.appendChild(leftPill);
  cardTime.appendChild(bigRow);

  const meter = el("div", "parent__meter");
  const fill = el("div", "parent__meter-fill");
  fill.style.width = pct + "%";
  if (pct >= 100) fill.className = "parent__meter-fill is-full";
  meter.appendChild(fill);
  cardTime.appendChild(meter);
  cardTime.appendChild(el("div", "parent__meter-sub",
    cfg.bedtimeEnabled === false ? "Bedtime lock off" : "Bedtime at " + (cfg.bedtime || defaultConfig().bedtime)));

  // History and the parental allowance have independent lifetimes.
  clearBtn.addEventListener("click", function () {
    opts.storage.removeItem("bobotv.progress");
    clearBtn.setAttribute("title", "History cleared");
    if (clearBtn.classList.contains("history-action")) clearBtn.lastChild.textContent = "History cleared";
  });

  // Manage Library card
  const cardLib = el("div", "pcard povw__lib");
  topRow.appendChild(cardLib);
  const libIco = el("div", "povw__lib-ico");
  libIco.innerHTML = '<svg viewBox="0 0 24 24" class="bt-icon"><rect x="3" y="5" width="18" height="14" rx="3"></rect><path d="M10 9l5 3-5 3z" fill="currentColor" stroke="none"></path></svg>';
  cardLib.appendChild(libIco);
  cardLib.appendChild(el("div", "povw__lib-num", String(approved) + " Active"));
  cardLib.appendChild(el("div", "povw__lib-sub", "Channels available for streaming"));
  const libBtn = el("button", "bt-cta", "Manage Library");
  if (nav) libBtn.addEventListener("click", function () { nav("Channels"); });
  cardLib.appendChild(libBtn);

  // --- Channel stats card ---
  const cardStats = el("div", "pcard");
  ov.appendChild(cardStats);
  cardStats.appendChild(el("h3", "parent__subtitle", "Channels"));
  const stats = el("div", "parent__stats");
  [["Approved", approved], ["Blocked channels", hiddenN], ["Blocked videos", blockedN]].forEach(function (s) {
    const c = el("div", "parent__stat");
    c.appendChild(el("div", "parent__stat-num", String(s[1])));
    c.appendChild(el("div", "parent__stat-label", s[0]));
    stats.appendChild(c);
  });
  cardStats.appendChild(stats);

  // --- Safety & privacy: 2x2 grid of always-on protections (real guarantees,
  // shown as locked-on indicators rather than fake switches). ---
  const cardSafety = el("div", "pcard");
  ov.appendChild(cardSafety);
  cardSafety.appendChild(el("h3", "parent__subtitle", "Safety & privacy"));
  const sgrid = el("div", "povw__safegrid");
  [
    ["No ads", "Nothing interrupts playback"],
    ["No profiling", "Anonymous counts; details only in a report you send"],
    ["Approved channels only", "You choose every creator"],
    ["History stays on this device", "Watch data never leaves the TV"]
  ].forEach(function (it) {
    const cell = el("div", "povw__safe");
    const ic = el("span", "povw__safe-ico");
    ic.innerHTML = SVG_CHECK;
    cell.appendChild(ic);
    const tx = el("div", "povw__safe-tx");
    tx.appendChild(el("div", "povw__safe-name", it[0]));
    tx.appendChild(el("div", "povw__safe-sub", it[1]));
    cell.appendChild(tx);
    sgrid.appendChild(cell);
  });
  cardSafety.appendChild(sgrid);

  // --- Help & feedback: one press sends the device details and the last
  // errors (js/report.js buildDiag), with an optional note. ---
  if (opts.sendFeedback) {
    const cardHelp = el("div", "pcard povw__help");
    ov.appendChild(cardHelp);
    cardHelp.appendChild(el("h3", "parent__subtitle", "Help & feedback"));
    cardHelp.appendChild(el("p", "pcard__sub",
      "Something not working? Send a report. It holds this device's type, app version and recent errors."));
    const helpRow = el("div", "povw__helprow");
    const note = el("input", "parent__input povw__helpnote");
    note.setAttribute("type", "text");
    note.setAttribute("maxlength", "500");
    note.setAttribute("placeholder", "What went wrong? (optional)");
    note.setAttribute("aria-label", "Feedback note (optional)");
    const sendBtn = el("button", "bt-cta povw__helpbtn", "Send feedback");
    sendBtn.addEventListener("click", function () {
      const state = sendBtn.getAttribute("data-state");
      if (state === "busy" || state === "sent") return;
      sendBtn.setAttribute("data-state", "busy");
      sendBtn.textContent = "Sending…";
      Promise.resolve(opts.sendFeedback(note.value || "")).then(function (r) {
        const ok = !!(r && r.ok);
        sendBtn.setAttribute("data-state", ok ? "sent" : "");
        sendBtn.textContent = ok ? "Feedback sent ✓"
          : r && r.status === 429 ? "Too many reports today" : "Not sent. Try again";
        if (ok) note.value = "";
      }, function () {
        sendBtn.setAttribute("data-state", "");
        sendBtn.textContent = "Not sent. Try again";
      });
    });
    helpRow.appendChild(note);
    helpRow.appendChild(sendBtn);
    cardHelp.appendChild(helpRow);
  }
  const historyHint = sgrid.lastChild.querySelector(".povw__safe-sub");
  const tvHint = historyHint.textContent;
  return function arrangeOverview(compact) {
    clearBtn.classList.toggle("history-action", compact);
    historyHint.textContent = compact ? "Clearing history keeps today’s usage" : tvHint;
    libBtn.textContent = compact ? "Manage channels" : "Manage Library";
    if (compact) {
      ov.appendChild(clearBtn);
      cardStats.appendChild(libBtn);
    } else {
      tActions.appendChild(clearBtn);
      cardLib.appendChild(libBtn);
    }
  };
}

let overlayEl = null;
let stopLayout = null;

function overlayFocusables() {
  if (!overlayEl) return [];
  const all = overlayEl.querySelectorAll("button, input");
  const out = [];
  for (let i = 0; i < all.length; i++) {
    // visible only (offsetParent is null for display:none / detached)
    if (!all[i].disabled && all[i].offsetParent !== null) out.push(all[i]);
  }
  return out;
}

function onOverlayKeydown(e) {
  const direction = arrowDirection(e);
  if (!direction) return;
  if (!overlayEl || overlayEl.classList.contains("hidden")) return;
  if (e.defaultPrevented) return;
  // While the math gate is showing, app.js owns the keypad navigation. Handling
  // it here too would move focus twice on a single press.
  var gate = overlayEl.querySelector(".parent__gate");
  if (gate && !gate.classList.contains("hidden")) return;
  e.preventDefault();
  const els = overlayFocusables();
  if (!els.length) return;
  const idx = els.indexOf(document.activeElement);
  if (idx === -1) { els[0].focus(); return; }
  const rects = els.map(function (el) {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  const next = nextByDirection(rects, idx, direction);
  if (els[next]) els[next].focus();
}

export function closeParent(container) {
  if (stopLayout) { stopLayout(); stopLayout = null; }
  document.removeEventListener("keydown", onOverlayKeydown);
  overlayEl = null;
  container.innerHTML = "";
  container.classList.add("hidden");
}

export function openParent(container, opts) {
  overlayEl = container;
  document.removeEventListener("keydown", onOverlayKeydown);
  document.addEventListener("keydown", onOverlayKeydown);
  container.classList.remove("hidden");
  showGate(container, opts);
}

function showGate(container, opts, retryCount) {
  // The gate is a centered modal card, not the full-bleed dashboard.
  container.classList.remove("parent--dash");
  buildMathGate({
    container: container,
    title: "Parent Gate",
    inlineAnswer: true,
    subtitle: "Please solve this math puzzle to enter the settings.",
    keypadClass: "parent__pad",
    showCloseBtn: true,
    retryCount: retryCount || 0,
    onClose: function () { if (opts && opts.onClose) opts.onClose(); },
    onSuccess: function () { showManager(container, opts); },
    onRetry: function (count) { showGate(container, opts, count); }
  });
}

// Inline stroke icons (currentColor) for the dashboard rail — static markup, no
// external/user data, so innerHTML is safe here.
var PDASH_ICONS = {
  Overview: '<svg viewBox="0 0 24 24" class="bt-icon"><rect x="3" y="3" width="8" height="8" rx="2"></rect><rect x="13" y="3" width="8" height="5" rx="2"></rect><rect x="13" y="10" width="8" height="11" rx="2"></rect><rect x="3" y="13" width="8" height="8" rx="2"></rect></svg>',
  Channels: '<svg viewBox="0 0 24 24" class="bt-icon"><rect x="3" y="5" width="18" height="14" rx="3"></rect><path d="M10 9l5 3-5 3z" fill="currentColor" stroke="none"></path></svg>',
  Settings: '<svg viewBox="0 0 24 24" class="bt-icon"><circle cx="12" cy="12" r="3"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"></path></svg>',
  Blocked: '<svg viewBox="0 0 24 24" class="bt-icon"><circle cx="12" cy="12" r="9"></circle><path d="M6 6l12 12"></path></svg>',
  Devices: '<svg viewBox="0 0 24 24" class="bt-icon"><rect x="2" y="4" width="14" height="10" rx="2"></rect><path d="M6 18h6"></path><rect x="17" y="8" width="5" height="12" rx="1.5"></rect></svg>'
};
var PDASH_PAGES = {
  Overview: { title: "Controls Overview", sub: "Check watch time and manage approved channels." },
  Channels: { title: "Channel Management", sub: "Add trusted creators or remove channels instantly." },
  Settings: { title: "Safety Dashboard", sub: "Set bedtime limits and daily viewing durations." },
  Blocked: { title: "Blocked", sub: "Hidden videos, channels and words." },
  Devices: { title: "Devices", sub: "Up to 5 devices share these channels, limits and blocks." }
};

function showManager(container, opts) {
  container.innerHTML = "";
  // Manager fills the screen as a dashboard (rail + main); the gate stays a
  // centered card. The modifier flips .parent from centered modal to full-bleed.
  container.classList.add("parent--dash");
  const panel = el("div", "pdash");

  const tabNames = opts.devices ? ["Overview", "Channels", "Settings", "Blocked", "Devices"] : ["Overview", "Channels", "Settings", "Blocked"];
  const tabButtons = {};
  const tabContents = {};

  // --- Left navigation rail ---
  const rail = el("div", "pdash__rail");
  const brand = el("div", "pdash__brand");
  const brandBadge = el("span", "pdash__brand-badge");
  brandBadge.innerHTML = '<svg viewBox="0 0 24 24" class="bt-icon"><rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg>';
  const brandText = el("div", "pdash__brand-text");
  brandText.appendChild(el("div", "pdash__brand-name", "Parent Gate"));
  brandText.appendChild(el("div", "pdash__brand-sub", "MANAGE SAFETY"));
  brand.appendChild(brandBadge);
  brand.appendChild(brandText);
  rail.appendChild(brand);

  const nav = el("div", "pdash__nav");
  tabNames.forEach(function (name) {
    const btn = el("button", "pdash__navitem");
    btn.setAttribute("data-tab", name);
    const ico = el("span", "pdash__navico");
    ico.innerHTML = PDASH_ICONS[name];
    btn.appendChild(ico);
    btn.appendChild(el("span", "pdash__navlabel", name));
    tabButtons[name] = btn;
    tabContents[name] = el("div", "parent__tab-content", "");
    nav.appendChild(btn);
  });
  rail.appendChild(nav);

  const railFoot = el("div", "pdash__railfoot");
  const done = el("button", "pdash__done", "Done");
  done.addEventListener("click", function () { if (opts.onClose) opts.onClose(); });
  railFoot.appendChild(done);
  rail.appendChild(railFoot);
  panel.appendChild(rail);

  // --- Main content area ---
  const main = el("div", "pdash__main");
  const pageHead = el("div", "pdash__pagehead");
  const pageTitle = el("h2", "pdash__pagetitle", PDASH_PAGES.Overview.title);
  const pageSub = el("p", "pdash__pagesub", PDASH_PAGES.Overview.sub);
  pageHead.appendChild(pageTitle);
  pageHead.appendChild(pageSub);
  main.appendChild(pageHead);

  const content = el("div", "pdash__body");
  tabNames.forEach(function (name) {
    content.appendChild(tabContents[name]);
  });
  main.appendChild(content);
  panel.appendChild(main);

  // Tab switching — rail nav items ARE the tabs; also swap the page title/sub.
  var activeTab = "Overview";
  function switchTab(name) {
    if (activeTab === name) return;
    tabButtons[activeTab].classList.remove("active");
    tabContents[activeTab].style.display = "none";
    tabButtons[name].classList.add("active");
    tabContents[name].style.display = "flex";
    tabContents[name].style.flexDirection = "column";
    pageTitle.textContent = PDASH_PAGES[name].title;
    pageSub.textContent = PDASH_PAGES[name].sub;
    tabButtons[activeTab].removeAttribute("aria-current");
    tabButtons[name].setAttribute("aria-current", "page");
    activeTab = name;
    content.scrollTop = 0;
    if (name === "Overview") {
      arrangeOverview = buildOverview(tabContents.Overview, opts, switchTab);
      arrangeOverview(mobile.matches);
    }
    if (name === "Blocked") appendBlockedSection();
    if (name === "Devices") refreshDevices(true);
    // Keep focus visible when a shortcut hides its own tab.
    tabButtons[name].focus();
  }
  Object.keys(tabButtons).forEach(function (name) {
    tabButtons[name].addEventListener("click", function () { switchTab(name); });
  });
  // Apply the initial tab state directly: switchTab("Overview") would no-op
  // because activeTab already === "Overview", leaving the content display:none.
  tabButtons[activeTab].classList.add("active");
  tabButtons[activeTab].setAttribute("aria-current", "page");
  tabContents[activeTab].style.display = "flex";
  tabContents[activeTab].style.flexDirection = "column";

  // --- Overview Tab Content (parent dashboard) ---
  let arrangeOverview = buildOverview(tabContents.Overview, opts, switchTab);

  // --- Channels Tab Content ---
  const channels = el("div", "parent__channels-tab");
  tabContents["Channels"].appendChild(channels);

  // Search box
  const searchRow = el("div", "parent__searchrow");
  const search = el("input", "parent__input");
  search.setAttribute("aria-label", "Search channels");
  search.setAttribute("placeholder", "Search channel name…");
  const searchBtn = el("button", "parent__btn parent__btn--sm", "Search");
  searchRow.appendChild(search);
  searchRow.appendChild(searchBtn);
  // searchRow is placed into the right column in the two-column layout below.

  // Current channels list (populated by refreshCurrent below). Appended after the
  // suggested/results block so the order is Search → Suggested → Current.
  const current = el("div", "parent__current");

  // --- Settings Tab Content ---
  const settings = el("div", "parent__settings");
  tabContents["Settings"].appendChild(settings);

  // --- Limits (global watch-time settings) in settings ---
  const limits = el("div", "parent__limits");
  limits.appendChild(el("h3", "parent__subtitle", "Watch-time limits"));
  const cfg = loadConfig(opts.storage) || defaultConfig();

  // Both controls commit together when the parent saves.
  var currentBudget = clampMinutes(String(cfg.budgetMin));
  var currentBedtime = cfg.bedtime;
  var currentBedtimeEnabled = cfg.bedtimeEnabled !== false;

  // The two control cards form one balanced group.
  const group = el("div", "parent__limits-group");
  const limitsStatus = el("p", "parent__status", "");
  limitsStatus.setAttribute("role", "status");

  let saveVersion = 0;
  async function saveLimits() {
    var b = clampMinutes(String(currentBudget));
    var bt = /^[0-2][0-9]:[0-5][0-9]$/.test(currentBedtime) ? currentBedtime : defaultConfig().bedtime;
    var next = {
      budgetMin: b, bedtime: bt,
      overrideMin: (cfg.overrideMin || defaultConfig().overrideMin),
      bedtimeEnabled: currentBedtimeEnabled
    };
    const version = ++saveVersion;
    try { saveConfig(opts.storage, next); }
    catch (e) { limitsStatus.textContent = "Could not save on this device."; return; }
    limitsStatus.textContent = "Saving…";
    if (opts.onLimitsChanged) opts.onLimitsChanged();
    chips.querySelector(".pchip--blue .pchip__val").textContent =
      Math.round(readUsage(opts.storage).usedMin || 0) + " / " + b + " Min";
    const ok = opts.persist && await opts.persist();
    if (version === saveVersion) {
      limitsStatus.textContent = ok ? "Saved." : "Saved on this device. Sync failed. Will retry.";
    }
  }

  // -- Daily Minutes card (light-grey; hero number + slider + Save/refresh) --
  const cardBudget = el("div", "pcard pcard--grey parent__limit-card");
  const budgetHead = el("div", "pcard__head pcard__head--lead");
  const bIco = el("span", "pcard__ico pcard__ico--amber"); bIco.innerHTML = SVG_TIMER;
  budgetHead.appendChild(bIco);
  const bHt = el("div");
  bHt.appendChild(el("div", "pcard__title", "Daily Minutes"));
  bHt.appendChild(el("div", "pcard__sub", "Maximum time per day"));
  budgetHead.appendChild(bHt);
  cardBudget.appendChild(budgetHead);
  const budgetRow = el("div", "parent__row parent__row--stack");
  budgetRow.appendChild(buildMinutesStepper({
    value: cfg.budgetMin,
    onChange: function (m) { currentBudget = m; }
  }));
  cardBudget.appendChild(budgetRow);
  // Save Limit + circular refresh, inside the card (matches the design).
  const saveRow = el("div", "psave-row");
  const saveBtn = el("button", "psave", "");
  saveBtn.innerHTML = '<span class="psave__ico"><svg viewBox="0 0 24 24" class="bt-icon"><path d="M5 4h11l3 3v13H5z"></path><path d="M8 4v5h7"></path><rect x="8" y="13" width="8" height="6"></rect></svg></span><span>Save Limit</span>';
  saveBtn.addEventListener("click", saveLimits);
  const refreshBtn = el("button", "prefresh", "");
  refreshBtn.setAttribute("aria-label", "Reset to saved");
  refreshBtn.innerHTML = '<svg viewBox="0 0 24 24" class="bt-icon"><path d="M4 12a8 8 0 1 1 2.3 5.6"></path><path d="M4 20v-5h5"></path></svg>';
  refreshBtn.addEventListener("click", function () {
    ++saveVersion;
    var saved = loadConfig(opts.storage) || defaultConfig();
    currentBudget = clampMinutes(String(saved.budgetMin));
    budgetRow.innerHTML = "";
    budgetRow.appendChild(buildMinutesStepper({ value: currentBudget, onChange: function (m) { currentBudget = m; } }));
    currentBedtime = saved.bedtime;
    currentBedtimeEnabled = saved.bedtimeEnabled !== false;
    renderBedtime();
    limitsStatus.textContent = "Reset to saved.";
  });
  saveRow.appendChild(saveBtn);
  saveRow.appendChild(refreshBtn);
  cardBudget.appendChild(saveRow);
  group.appendChild(cardBudget);

  // -- Bedtime card (light-blue; − + time, ring, Enable bar) --
  const cardBed = el("div", "pcard pcard--blue parent__limit-card");
  const bedHead = el("div", "pcard__head pcard__head--lead");
  const mIco = el("span", "pcard__ico pcard__ico--sky"); mIco.innerHTML = SVG_MOON;
  bedHead.appendChild(mIco);
  const bedHt = el("div");
  bedHt.appendChild(el("div", "pcard__title", "Bedtime"));
  bedHt.appendChild(el("div", "pcard__sub", "Automatic lock-out"));
  bedHead.appendChild(bedHt);
  cardBed.appendChild(bedHead);
  const bedRow = el("div", "parent__row parent__row--stack");
  const enRow = el("div", "pbed__enable");
  cardBed.appendChild(bedRow);
  cardBed.appendChild(buildBedtimeRing(cfg.bedtime));
  cardBed.appendChild(enRow);
  // A tap anywhere on the row toggles the switch (a larger touch target).
  enRow.addEventListener("click", function (e) {
    if (e.target.closest(".bt-switch")) return;
    const sw = enRow.querySelector(".bt-switch");
    if (sw) sw.click();
  });
  function renderBedtime() {
    bedRow.innerHTML = "";
    function updateRing(t) {
      currentBedtime = t;
      cardBed.replaceChild(buildBedtimeRing(t), cardBed.querySelector(".pbed__ring"));
    }
    bedRow.appendChild(buildTimePicker({ value: currentBedtime, onChange: updateRing }));
    updateRing(currentBedtime);
    enRow.innerHTML = "";
    enRow.appendChild(el("span", "pbed__enable-label", "Enable Bedtime"));
    enRow.appendChild(buildSwitch(currentBedtimeEnabled, function (on) {
      currentBedtimeEnabled = on;
      cardBed.classList.toggle("is-off", !on);
    }));
    cardBed.classList.toggle("is-off", !currentBedtimeEnabled);
  }
  renderBedtime();
  group.appendChild(cardBed);

  limits.appendChild(group);
  limits.appendChild(limitsStatus);

  // Status chips (all real data).
  const usageS = readUsage(opts.storage);
  const usedS = Math.round(usageS.usedMin || 0);
  const totalS = cfg.budgetMin || defaultConfig().budgetMin;
  function statChip(cls, ico, label, val) {
    const c = el("div", "pchip " + cls);
    const i = el("span", "pchip__ico"); i.innerHTML = ico; c.appendChild(i);
    const t = el("div");
    t.appendChild(el("div", "pchip__label", label));
    t.appendChild(el("div", "pchip__val", val));
    c.appendChild(t);
    return c;
  }
  const chips = el("div", "pchips");
  chips.appendChild(statChip("pchip--green", SVG_CHECK, "Status", "Safety Active"));
  chips.appendChild(statChip("pchip--blue", SVG_TIMER, "Used Today", usedS + " / " + totalS + " Min"));
  chips.appendChild(statChip("pchip--amber", SVG_TV, "Channels", String(effectiveChannels(opts.baked, opts.storage).length) + " active"));
  limits.appendChild(chips);

  settings.appendChild(limits);

  // --- Blocked words (family keyword filter, 2026-12-23; shown on the Blocked tab) ---
  // A video whose title, description or tags hold one of these words is
  // hidden on every device in the family. Each word is a button: press it to
  // remove it. Changes save at once, like channels.
  // Same layout as "Blocked videos" above it: a heading, then one panel.
  const words = el("div", "pwords");
  words.appendChild(el("h4", "parent__subsubtitle", "Block videos by word"));
  const wordsBox = el("div", "pwords__box");
  words.appendChild(wordsBox);
  wordsBox.appendChild(el("p", "pwords__sub",
    "Videos with any of these words in the title, description or tags are hidden. Plurals count too: \"ghost\" also hides \"ghosts\"."));
  const chipsBox = el("div", "pwords__chips");
  const addRow = el("div", "pwords__add");
  const wordInput = el("input", "parent__input pwords__input");
  wordInput.setAttribute("type", "text");
  wordInput.setAttribute("maxlength", "40");
  wordInput.setAttribute("placeholder", "Add a word, e.g. dragon");
  wordInput.setAttribute("aria-label", "Add a blocked word");
  const addWordBtn = el("button", "bt-cta pwords__addbtn", "Add word");
  addRow.appendChild(wordInput);
  addRow.appendChild(addWordBtn);
  const wordsStatus = el("p", "parent__status pwords__status", "");
  wordsStatus.setAttribute("role", "status");
  const resetWords = el("button", "parent__btn parent__btn--sm pwords__reset", "Use starter words");
  function currentWords() { return loadKeywords(opts.storage) || DEFAULT_KEYWORDS.slice(); }
  function saveWords(list, message) {
    saveKeywords(opts.storage, cleanKeywords(list) || []);
    if (opts.persist) opts.persist();
    if (opts.onChannelsChanged) opts.onChannelsChanged();
    renderWords();
    wordsStatus.textContent = message;
  }
  function renderWords() {
    const focusedWord = document.activeElement && document.activeElement.getAttribute
      ? document.activeElement.getAttribute("data-word") : null;
    chipsBox.innerHTML = "";
    const list = currentWords();
    if (!list.length) chipsBox.appendChild(el("p", "parent__status", "No words yet. Every video from your channels shows."));
    list.forEach(function (w, i) {
      const chip = el("button", "pwords__chip");
      chip.setAttribute("data-word", w);
      chip.setAttribute("aria-label", "Remove " + w);
      chip.appendChild(el("span", "pwords__word", w));
      chip.appendChild(el("span", "pwords__x", "×"));
      chip.addEventListener("click", function (e) {
        const next = currentWords().filter(function (x) { return x !== w; });
        saveWords(next, "Removed \"" + w + "\".");
        // Remote OK (click with detail 0): keep focus in the chip list after
        // the redraw. A tap or mouse click does not move focus to a new chip.
        if (e.detail !== 0) return;
        const chips = chipsBox.querySelectorAll(".pwords__chip");
        (chips[Math.min(i, chips.length - 1)] || wordInput).focus();
      });
      chipsBox.appendChild(chip);
    });
    if (focusedWord) {
      const again = chipsBox.querySelector('[data-word="' + focusedWord.replace(/"/g, "") + '"]');
      if (again) again.focus();
    }
  }
  function addWord() {
    const w = (cleanKeywords([wordInput.value]) || [])[0];
    if (!w) { wordsStatus.textContent = "Type a word first."; return; }
    const list = currentWords();
    if (list.indexOf(w) !== -1) { wordsStatus.textContent = "\"" + w + "\" is already blocked."; return; }
    if (list.length >= MAX_KEYWORDS) { wordsStatus.textContent = "You can block up to " + MAX_KEYWORDS + " words."; return; }
    wordInput.value = "";
    saveWords(list.concat([w]), "Blocked \"" + w + "\". Matching videos hide after you close Parents.");
  }
  addWordBtn.addEventListener("click", addWord);
  wordInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { addWord(); return; }
    // Remote Right at the end of the text goes to "Add word" (spatial nav
    // alone picks a nearer chip, because the text box is wide).
    if ((e.key === "ArrowRight" || e.keyCode === 39) && wordInput.selectionStart === wordInput.value.length) {
      e.preventDefault();
      addWordBtn.focus();
    }
  });
  resetWords.addEventListener("click", function () { saveWords(DEFAULT_KEYWORDS.slice(), "Starter words restored."); });
  // The add row sits above the chips so the remote reaches the text box with
  // Up from the first chip row (spatial nav scores by centre distance).
  wordsBox.appendChild(addRow);
  wordsBox.appendChild(chipsBox);
  wordsBox.appendChild(resetWords);
  wordsBox.appendChild(wordsStatus);
  renderWords();

  const status = el("p", "parent__status", "");
  const results = el("div", "parent__results");

  // Two-column layout (Channel Management mockup):
  //   left  = Current channels + "Add Custom" card
  //   right = Search + Suggested + "Smart Safety" info card
  const chCols = el("div", "chcols");
  const chLeft = el("div", "chcol chcol--left");
  const chRight = el("div", "chcol chcol--right");
  chLeft.appendChild(current);
  chLeft.appendChild(buildAddCustom());
  chRight.appendChild(searchRow);
  chRight.appendChild(status);
  chRight.appendChild(results);
  chRight.appendChild(buildSmartSafety());
  chCols.appendChild(chLeft);
  chCols.appendChild(chRight);
  channels.appendChild(chCols);

  // Blocked tab content
  const blocked = el("div", "parent__blocked");
  tabContents["Blocked"].appendChild(blocked);
  // Blocked words live on the Blocked tab, after the blocked videos and channels.
  tabContents["Blocked"].appendChild(words);

  // Initialize blocked section on load (appendBlockedSection is hoisted below)
  appendBlockedSection();

  // Devices tab content: the family's devices, a join code for a new one, and
  // Remove (asks once more before it acts).
  const devicesBox = el("div", "parent__blocked parent__devices");
  if (opts.devices) tabContents["Devices"].appendChild(devicesBox);
  let joinCode = null;
  let confirmRemove = "";
  let deviceMsg = "";

  function deviceRow(d, self) {
    const row = el("div", "parent__row");
    const copy = el("div", "parent__rowcopy");
    copy.appendChild(el("div", "parent__rowtitle", (d.name || "Device") + (self ? " (this device)" : "")));
    copy.appendChild(el("div", "parent__rowmeta", "Added " + String(d.joinedAt || "").slice(0, 10)));
    row.appendChild(copy);
    if (!self) {
      const asking = confirmRemove === d.id;
      const rm = el("button", "parent__btn parent__btn--sm" + (asking ? " parent__btn--danger" : ""), asking ? "Confirm remove" : "Remove");
      rm.addEventListener("click", function () {
        if (confirmRemove !== d.id) { confirmRemove = d.id; renderDevices(); return; }
        rm.disabled = true;
        opts.devices.remove(d.id).then(function (r) {
          confirmRemove = "";
          deviceMsg = r && r.ok ? "Removed. That device must join again with a code." : "Couldn't remove it. Check the connection.";
          renderDevices();
        });
      });
      row.appendChild(rm);
    }
    return row;
  }

  function renderDevices() {
    if (!opts.devices) return;
    const restore = retainListFocus(devicesBox, tabButtons.Devices);
    devicesBox.innerHTML = "";
    const info = opts.devices.list();
    const me = opts.devices.thisDevice();
    const list = el("div", "parent__list");
    info.devices.forEach(function (d) { list.appendChild(deviceRow(d, d.self || d.id === me)); });
    devicesBox.appendChild(el("h4", "parent__subsubtitle", info.devices.length + " of " + info.maxDevices + " devices"));
    devicesBox.appendChild(list);

    devicesBox.appendChild(el("h4", "parent__subsubtitle", "Add a device"));
    if (joinCode) {
      const code = el("p", "parent__joincode", joinCode.code.slice(0, 3) + " " + joinCode.code.slice(3));
      code.setAttribute("aria-label", "Join code " + joinCode.code.split("").join(" "));
      devicesBox.appendChild(code);
      devicesBox.appendChild(el("p", "parent__rowmeta", "On the new device, open Bobo TV, choose Join a family and enter this code. It works once, for 10 minutes."));
    } else {
      devicesBox.appendChild(el("p", "parent__rowmeta", "Get a 6-digit code, then enter it on the new device."));
    }
    const full = info.devices.length >= info.maxDevices;
    const get = el("button", "parent__btn parent__btn--sm", joinCode ? "New code" : "Get a code");
    if (full) { get.disabled = true; devicesBox.appendChild(el("p", "parent__status", "This family is full. Remove a device first.")); }
    get.addEventListener("click", function () {
      get.disabled = true;
      opts.devices.newCode().then(function (r) {
        joinCode = r && r.ok && r.body ? r.body : null;
        deviceMsg = joinCode ? "" : "Couldn't make a code. Check the connection.";
        renderDevices();
        const again = devicesBox.querySelector(".parent__devices-get");
        if (again) again.focus();
      });
    });
    get.classList.add("parent__devices-get");
    devicesBox.appendChild(get);
    devicesBox.appendChild(el("p", "parent__status", deviceMsg));
    restore();
  }

  function refreshDevices(fetchNow) {
    if (!opts.devices) return;
    renderDevices();
    if (fetchNow) opts.devices.refresh().then(function () { if (devicesBox.isConnected) renderDevices(); });
  }

  function channelNameFor(id) {
    const state = readState(opts.storage);
    const known = {};
    (opts.baked || []).concat(state.added || []).forEach(function (c) {
      if (!c || !c.id) return;
      if (!known[c.id]) known[c.id] = c.name || c.id;
    });
    return known[id] || id;
  }

  // Replacing a list detaches the focused button. Prefer its next neighbour.
  function retainListFocus(list, fallback) {
    const index = Array.from(list.querySelectorAll("button")).indexOf(document.activeElement);
    return function () {
      if (index < 0 || !list.isConnected) return;
      const items = list.querySelectorAll("button");
      (items[Math.min(index, items.length - 1)] || fallback).focus();
    };
  }

  function appendBlockedSection() {
    const restore = retainListFocus(blocked, tabButtons.Blocked);
    blocked.innerHTML = "";
    // The dashboard page header already reads "Blocked" — no duplicate heading.
    blocked.appendChild(el("h4", "parent__subsubtitle", "Blocked videos"));
    const blockedVideos = loadBlockedVideos(opts.storage);
    if (!blockedVideos.length) {
      blocked.appendChild(el("p", "parent__status", "No blocked videos."));
    } else {
      const videoList = el("div", "parent__list");
      blockedVideos.forEach(function (video) {
        const row = el("div", "parent__row");
        if (video.thumbnail) {
          const img = el("img", "parent__thumb");
          img.setAttribute("alt", "");
          img.src = video.thumbnail;
          row.appendChild(img);
        }
        const copy = el("div", "parent__rowcopy");
        copy.appendChild(el("div", "parent__rowtitle", video.title || video.id));
        copy.appendChild(el("div", "parent__rowmeta", channelNameFor(video.channelId)));
        row.appendChild(copy);
        const rm = el("button", "parent__btn parent__btn--sm", "Unblock");
        rm.addEventListener("click", function () {
          unblockVideo(opts.storage, video.id);
          if (opts.persist) opts.persist();
          appendBlockedSection();
        });
        row.appendChild(rm);
        videoList.appendChild(row);
      });
      blocked.appendChild(videoList);
    }

    blocked.appendChild(el("h4", "parent__subsubtitle", "Blocked channels"));
    const hidden = readState(opts.storage).hidden || [];
    if (!hidden.length) {
      blocked.appendChild(el("p", "parent__status", "No blocked channels."));
    } else {
      const hiddenList = el("div", "parent__list");
      hidden.forEach(function (id) {
        const row = el("div", "parent__row");
        const copy = el("div", "parent__rowcopy");
        copy.appendChild(el("div", "parent__rowtitle", channelNameFor(id)));
        copy.appendChild(el("div", "parent__rowmeta", id));
        row.appendChild(copy);
        const rm = el("button", "parent__btn parent__btn--sm", "Unblock");
        rm.addEventListener("click", function () {
          if (atChannelLimit(opts.baked, opts.storage)) { copy.lastChild.textContent = CHANNEL_LIMIT_TEXT; return; }
          unhide(opts.storage, id);
          if (opts.requestCrawl) opts.requestCrawl(id);
          if (opts.persist) opts.persist();
          if (opts.onChannelsChanged) opts.onChannelsChanged();
          refreshCurrent();
          appendBlockedSection();
        });
        row.appendChild(rm);
        hiddenList.appendChild(row);
      });
      blocked.appendChild(hiddenList);
    }
    restore();
  }

  function refreshCurrent() {
    const restore = retainListFocus(current, search);
    current.innerHTML = "";
    const list = effectiveChannels(opts.baked, opts.storage);
    const notForKids = {};
    loadNotForKids(opts.storage).forEach(function (id) { notForKids[id] = true; });
    // Header: "Current Channels" + an "N Active" badge.
    const head = el("div", "chcol__head");
    head.appendChild(el("h3", "parent__subtitle", "Current Channels"));
    head.appendChild(el("span", "chbadge", list.length + " Active"));
    current.appendChild(head);
    if (!list.length) { current.appendChild(el("p", "parent__status", "No channels yet — add some from Suggested.")); restore(); return; }
    // Rows live in their own bounded scroll area so a long list (20-30+
    // channels) stays navigable and never pushes other controls off-screen.
    const listBox = el("div", "parent__list chcards");
    list.forEach(function (c) {
      const card = el("div", "chcard");
      const av = el("span", "chcard__av");
      if (c.thumbnail) {
        const img = el("img", "chcard__avimg");
        img.setAttribute("referrerpolicy", "no-referrer");
        img.setAttribute("alt", "");
        img.src = c.thumbnail;
        av.appendChild(img);
      } else {
        av.textContent = ((c.name || c.id || "?").charAt(0) || "?").toUpperCase();
      }
      card.appendChild(av);
      const tx = el("div", "chcard__tx");
      tx.appendChild(el("div", "chcard__name", c.name || c.id));
      // Kid check (2026-12-23): a channel followed before the check that does
      // not pass keeps playing; the parent decides whether to remove it.
      if (notForKids[c.id]) {
        card.classList.add("chcard--warn");
        tx.appendChild(el("div", "chcard__meta chcard__warn", "Not marked for kids"));
      } else {
        tx.appendChild(el("div", "chcard__meta", "Approved channel"));
      }
      card.appendChild(tx);
      const rm = el("button", "chremove", "Remove");
      rm.appendChild(el("span", "chremove-suffix", " Channel"));
      rm.setAttribute("aria-label", "Remove " + (c.name || c.id));
      rm.addEventListener("click", function () {
        hideChannel(opts.storage, c.id);
        if (opts.persist) opts.persist();
        if (opts.onChannelsChanged) opts.onChannelsChanged();
        refreshCurrent();
      });
      card.appendChild(rm);
      listBox.appendChild(card);
    });
    current.appendChild(listBox);
    restore();
  }

  // "Add Custom" card — subscribe a channel by pasting a YouTube channel URL or
  // a raw UC… id (the backend already crawls by channel id).
  function buildAddCustom() {
    const card = el("div", "chadd");
    const ico = el("div", "chadd__plus", "+");
    card.appendChild(ico);
    card.appendChild(el("div", "chadd__title", "Add Custom"));
    card.appendChild(el("div", "chadd__sub", "Paste a channel URL or ID"));
    const input = el("input", "parent__input chadd__input");
    input.setAttribute("type", "text");
    input.setAttribute("aria-label", "Channel URL or ID");
    input.setAttribute("placeholder", "https://youtube.com/channel/UC… or UC…");
    card.appendChild(input);
    const note = el("p", "parent__status chadd__note", "");
    const btn = el("button", "parent__btn parent__btn--sm", "Add channel");
    btn.addEventListener("click", function () {
      var raw = (input.value || "").trim();
      var m = raw.match(/(UC[0-9A-Za-z_-]{20,})/);
      if (!m) { note.textContent = "Paste a link with /channel/UC… or a UC… id."; return; }
      var id = m[1];
      var have = effectiveChannels(opts.baked, opts.storage).map(function (c) { return c.id; });
      if (have.indexOf(id) !== -1) { note.textContent = "That channel is already added."; return; }
      if (atChannelLimit(opts.baked, opts.storage)) { note.textContent = CHANNEL_LIMIT_TEXT; return; }
      if (btn.disabled) return;
      btn.disabled = true;
      note.textContent = "Checking the channel…";
      kidCheck(id).then(function (v) {
        btn.disabled = false;
        if (!v.ok) { note.textContent = NOT_FOR_KIDS_MESSAGE; return; }
        addChannel(opts.storage, { id: id, name: id });
        if (opts.requestCrawl) opts.requestCrawl(id);
        if (opts.persist) opts.persist();
        if (opts.onChannelsChanged) opts.onChannelsChanged();
        input.value = "";
        note.textContent = "Added — videos will appear after the next refresh.";
        refreshCurrent();
      }, function (err) {
        btn.disabled = false;
        note.textContent = searchErrorMessage(err);
      });
    });
    card.appendChild(btn);
    card.appendChild(note);
    return card;
  }

  // Orange "Smart Safety" info card — honest description of the whitelist model.
  function buildSmartSafety() {
    const card = el("div", "chsafe");
    card.appendChild(el("div", "chsafe__title", "Smart Safety"));
    card.appendChild(el("p", "chsafe__body", "Bobo TV only ever plays channels you approve here. There is no search, no recommendations, and no way for your child to wander off your list."));
    return card;
  }

  // Kid check before an add (js/search.js checkChannelKid via app.js).
  function kidCheck(id) {
    return opts.kidCheck ? Promise.resolve(opts.kidCheck(id)) : Promise.resolve({ ok: true });
  }

  function effectiveIds() {
    return effectiveChannels(opts.baked, opts.storage).map(function (c) { return c.id; });
  }

  // Build a compact channel tile: a focusable button showing the channel icon
  // + name; clicking it adds the channel. `afterAdd(tile)` runs once added.
  function addTile(ch, afterAdd) {
    const tile = el("button", "parent__tile");
    if (ch.thumbnail) {
      const img = el("img", "parent__tileimg");
      // referrerPolicy BEFORE src: yt3.ggpht.com avatars hotlink-block on Referer.
      img.setAttribute("referrerpolicy", "no-referrer");
      img.setAttribute("alt", "");
      img.src = ch.thumbnail;
      tile.appendChild(img);
    }
    tile.appendChild(el("span", "parent__tilename", ch.name));
    tile.addEventListener("click", function () {
      if (tile.classList.contains("parent__tile--busy")) return;
      if (atChannelLimit(opts.baked, opts.storage)) { status.textContent = CHANNEL_LIMIT_TEXT; return; }
      tile.classList.add("parent__tile--busy");      // CSS shows a spinner + dims
      // Search results already passed the kid check on the server; suggested
      // tiles have not, so check them first (a cached verdict costs nothing).
      const checked = ch.kidChecked ? Promise.resolve({ ok: true }) : kidCheck(ch.id);
      checked.then(function (v) {
        if (v.ok) { addNow(); return; }
        tile.classList.remove("parent__tile--busy");
        status.textContent = NOT_FOR_KIDS_MESSAGE;
      }, function (err) {
        tile.classList.remove("parent__tile--busy");
        status.textContent = searchErrorMessage(err);
      });
    });
    function addNow() {
      addChannel(opts.storage, { id: ch.id, name: ch.name });
      // Fire-and-forget: crawl this channel's videos into the cache in the
      // background so the add stays instant (videos appear on the next refresh).
      if (opts.requestCrawl) opts.requestCrawl(ch.id);
      var done = function () {
        if (!tile.isConnected) return;
        tile.classList.remove("parent__tile--busy");
        if (opts.onChannelsChanged) opts.onChannelsChanged();
        refreshCurrent();
        if (afterAdd) afterAdd(tile);
      };
      // persist() saves the list (fast now — no inline crawl); brief busy state.
      if (opts.persist) { Promise.resolve(opts.persist()).then(done, done); }
      else { done(); }
    }
    return tile;
  }

  // Default (empty search): suggested channels not already in the list, as a
  // grid. Restore focus only when the user is still in that grid.
  function renderDefault() {
    status.textContent = "";
    results.innerHTML = "";
    results.appendChild(el("h3", "parent__subtitle", "Suggested channels"));
    const list = filterSuggestions(opts.suggested, effectiveIds());
    if (!list.length) {
      results.appendChild(el("p", "parent__status", "All set — search to add more."));
      return;
    }
    const grid = el("div", "parent__grid");
    list.forEach(function (ch, i) {
      grid.appendChild(addTile(ch, function () {
        const restore = retainListFocus(results, search);
        renderDefault();
        restore();
      }));
    });
    results.appendChild(grid);
  }

  let searchVersion = 0;
  function doSearch() {
    const version = ++searchVersion;
    const q = search.value.trim();
    if (!q) { renderDefault(); return; }
    status.textContent = "Searching…";
    results.innerHTML = "";
    showLoading(results);
    let hiddenN = 0;
    opts.searchFn(q, function (n) { hiddenN = n; }).then(function (channels) {
      if (version !== searchVersion || !results.isConnected) return;
      hideLoading(results);
      const note = hiddenMessage(hiddenN);
      status.textContent = channels.length ? note : (note ? "No channels for kids found. " + note : "No channels found.");
      channels.forEach(function (ch) { ch.kidChecked = true; });
      const grid = el("div", "parent__grid");
      channels.forEach(function (ch) {
        grid.appendChild(addTile(ch, function (tile) {
          // Keep focus on a neighbour before disabling the added tile (a
          // disabled button can't hold focus, which would drop it to Done).
          const focused = document.activeElement === tile;
          const choices = Array.from(grid.querySelectorAll("button:not(:disabled)"));
          const index = choices.indexOf(tile);
          const next = choices[index + 1] || choices[index - 1] || search;
          tile.classList.add("parent__tile--added");
          tile.disabled = true;
          if (focused) next.focus();
        }));
      });
      results.appendChild(grid);
    }).catch(function (err) {
      if (version !== searchVersion || !results.isConnected) return;
      hideLoading(results);
      // 429 from /api/search (rate limited) gets its own message.
      status.textContent = searchErrorMessage(err);
    });
  }

  searchBtn.addEventListener("click", doSearch);
  search.addEventListener("keydown", function (e) { if (e.key === "Enter") doSearch(); });
  // Clearing the search box returns to the suggested-channels default.
  search.addEventListener("input", function () {
    if (search.value.trim() === "") {
      ++searchVersion;
      renderDefault();
    }
  });

  // Move the existing controls so rotation preserves pending edits and search results.
  const mobile = window.matchMedia("(max-width: 1023px), (max-width: 1279px) and (pointer: coarse)");
  function arrangeDashboard() {
    const compact = mobile.matches;
    panel.classList.toggle("pdash--mobile", compact);
    brandText.firstChild.textContent = compact ? "Parent Controls" : "Parent Gate";
    done.textContent = compact ? "×" : "Done";
    done.setAttribute("aria-label", compact ? "Close parent controls" : "Done");
    saveBtn.lastChild.textContent = compact ? "Save limits" : "Save Limit";
    if (compact) limits.insertBefore(saveRow, limitsStatus);
    else cardBudget.appendChild(saveRow);
    arrangeOverview(compact);
  }
  arrangeDashboard();
  mobile.addListener(arrangeDashboard);
  stopLayout = function () { mobile.removeListener(arrangeDashboard); };
  container.appendChild(panel);
  refreshCurrent();
  renderDefault();
  tabButtons[activeTab].focus();
}
