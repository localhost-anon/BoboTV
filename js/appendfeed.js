// js/appendfeed.js
// Infinite-append feed: render an initial batch of tiles and append more as the
// user scrolls (IntersectionObserver) or D-pads toward the bottom — smooth,
// since existing tiles are never re-rendered. A bottom sentinel shows a brief
// loader on each append. Each batch uses the filtered videos already in memory.
import { nextFocusIndex } from "./nav.js";
import { buildTile } from "./feed.js";
import { bindTilePress } from "./longpress.js";

export function createAppendFeed(container, opts) {
  var cols = opts.columns;
  var batch = opts.batchSize || 24;
  var onSelect = opts.onSelect;
  var onLongPress = opts.onLongPress || function () {};

  var videos = [];
  var rendered = 0;
  var currentFocus = -1;
  var sentinel = null;
  var observer = null;
  var loaderTimer = null;

  function canAppendMore() { return rendered < videos.length; }

  function showLoader() { if (sentinel) sentinel.classList.add("is-loading"); }
  function hideLoader() { if (sentinel) sentinel.classList.remove("is-loading"); }
  function flashLoader() {
    showLoader();
    if (loaderTimer) clearTimeout(loaderTimer);
    loaderTimer = setTimeout(hideLoader, 300);
  }

  function wireTile(tile, video) {
    tile.addEventListener("focus", function () { currentFocus = Number(tile.dataset.index); });
    bindTilePress(tile, {
      thresholdMs: 550,
      onShortPress: function () { currentFocus = Number(tile.dataset.index); onSelect(video); },
      onLongPress: function () { onLongPress(video); }
    });
  }

  function appendBatch() {
    if (!canAppendMore()) return;
    var end = Math.min(videos.length, rendered + batch);
    var html = "";
    for (var i = rendered; i < end; i++) html += buildTile(videos[i]);
    var tmp = document.createElement("div");
    tmp.innerHTML = html;
    var nodes = tmp.querySelectorAll(".tile");
    for (var j = 0; j < nodes.length; j++) {
      nodes[j].dataset.index = String(rendered + j);
      wireTile(nodes[j], videos[rendered + j]);
      container.insertBefore(nodes[j], sentinel); // keep the sentinel last
    }
    rendered = end;
    flashLoader();
    if (!canAppendMore()) disconnectObserver();
  }

  function disconnectObserver() { if (observer) { observer.disconnect(); observer = null; } }
  function setupObserver() {
    disconnectObserver();
    if (typeof IntersectionObserver === "undefined" || !sentinel) return;
    observer = new IntersectionObserver(function (entries) {
      for (var k = 0; k < entries.length; k++) { if (entries[k].isIntersecting) appendBatch(); }
    }, { root: container, rootMargin: "500px" });
    observer.observe(sentinel);
  }

  function focusIndex(i) {
    if (i < 0 || i >= rendered) return;
    var tile = container.querySelector('[data-index="' + i + '"]');
    if (tile) {
      currentFocus = i;
      tile.focus();
      if (tile.scrollIntoView) tile.scrollIntoView({ block: "nearest" });
    }
  }

  function focusFirst() { currentFocus = -1; focusIndex(0); }
  function refocus() { if (currentFocus > -1 && currentFocus < rendered) { focusIndex(currentFocus); } else { focusFirst(); } }

  function handleArrow(key) {
    if (key === "ArrowUp" && currentFocus > -1 && currentFocus < cols) { return { moved: false, exitTop: true }; }
    if (currentFocus === -1) { focusIndex(0); return { moved: true, exitTop: false }; }
    // Moving down at/near the last rendered row → append before we move.
    if (key === "ArrowDown" && currentFocus + cols >= rendered && canAppendMore()) { appendBatch(); }
    var i2 = nextFocusIndex(currentFocus, key, rendered, cols);
    if (i2 !== currentFocus) { focusIndex(i2); return { moved: true, exitTop: false }; }
    return { moved: false, exitTop: false };
  }

  function setVideos(list) {
    videos = list || [];
    rendered = 0;
    currentFocus = -1;
    container.innerHTML = "";
    sentinel = document.createElement("div");
    sentinel.className = "feed__sentinel";
    container.appendChild(sentinel);
    setupObserver();
    appendBatch(); // first batch
    container.scrollTop = 0;
  }

  function dispose() {
    disconnectObserver();
    if (loaderTimer) clearTimeout(loaderTimer);
    videos = [];
    sentinel = null;
  }

  function count() { return videos.length; }

  return { dispose: dispose, setVideos: setVideos, focusIndex: focusIndex, focusFirst: focusFirst, refocus: refocus, handleArrow: handleArrow, count: count };
}
