// js/sections.js
// Sectioned home: a vertical stack of sections, each = a title + a horizontal
// row of video cards. Grid moves use column indexes. Crossing sections uses
// the nearest visible column. Mount distant channel rows as the viewer scrolls.
import { buildTile } from "./feed.js";
import { bindTilePress } from "./longpress.js";

export function createSectionedFeed(container, opts) {
  var onSelect = opts.onSelect || function () {};
  var onLongPress = opts.onLongPress || function () {};
  var onExitTop = opts.onExitTop || function () {};
  var rowCap = opts.rowCap || 12;
  const channelRows = new WeakMap();

  function wireTile(tile, video, kind) {
    tile.__video = video;
    function remember() {
      lastId = tile.dataset.videoId;
      const section = tile.closest(".home-section");
      if (section) lastSection = section.dataset.section;
    }
    tile.addEventListener("focus", remember);
    bindTilePress(tile, {
      thresholdMs: 550,
      onShortPress: function () { remember(); onSelect(video, kind); },
      onLongPress: function () { remember(); onLongPress(video); }
    });
  }

  let lastId = null;
  let lastSection = null;
  let remaining = [];
  let gridWidth = 0;
  let columnCount = 1;

  function focusEl(el) {
    if (!el) return;
    el.focus();
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    // Nearest scrolling shows the tile but can leave its heading clipped.
    const row = el.parentElement;
    if (container.scrollTop && row.parentElement === container.firstElementChild) {
      const firstRow = row.classList.contains("home-row") ||
        Array.prototype.indexOf.call(row.children, el) < columns(row);
      if (firstRow && row.offsetTop + el.offsetHeight <= container.clientHeight) container.scrollTop = 0;
    }
  }

  function focusFirst() { focusEl(container.querySelector(".tile")); }

  function refocus() {
    if (lastId) {
      const matches = Array.from(container.querySelectorAll(".tile")).filter(function (tile) {
        return tile.dataset.videoId === lastId;
      });
      const sameSection = matches.find(function (tile) {
        return tile.closest(".home-section").dataset.section === lastSection;
      });
      if (matches.length) { focusEl(sameSection || matches[0]); return; }
    }
    focusFirst();
  }

  // Read the computed grid only when the viewport changes. The horizontal
  // rails can scroll independently, so measure only the destination rail.
  function columns(row) {
    if (gridWidth !== window.innerWidth) {
      gridWidth = window.innerWidth;
      columnCount = getComputedStyle(row).gridTemplateColumns.split(" ").length;
    }
    return columnCount;
  }

  function neighbour(tile, key) {
    const horizontal = key === "ArrowLeft" || key === "ArrowRight";
    const forward = key === "ArrowRight" || key === "ArrowDown";
    const row = tile.parentElement;
    const section = row.parentElement;
    const grid = row.classList.contains("home-grid");
    if (horizontal || grid) {
      const step = horizontal ? 1 : columns(row);
      const at = Array.prototype.indexOf.call(row.children, tile);
      const next = at + (forward ? step : -step);
      // A rapid series of Right presses can beat the scroll event.
      if (key === "ArrowRight" && next === row.children.length) appendChannelBatch(row);
      if (row.children[next]) return row.children[next];
      if (!horizontal && forward && at < Math.floor((row.children.length - 1) / step) * step) {
        return row.lastElementChild;
      }
    }
    if (forward && !section.nextElementSibling) appendMore();
    const other = forward ? section.nextElementSibling : section.previousElementSibling;
    if (!other) return null;
    const dest = other.lastElementChild;
    if (horizontal) return forward ? dest.firstElementChild : dest.lastElementChild;
    const count = dest.children.length;
    const cols = dest.classList.contains("home-grid") ? columns(dest) : count;
    const start = forward ? 0 : Math.floor((count - 1) / cols) * cols;
    const center = tile.getBoundingClientRect();
    let distance = Infinity;
    let best = null;
    for (let i = start; i < count && i < start + cols; i++) {
      const box = dest.children[i].getBoundingClientRect();
      const delta = Math.abs(box.left + box.width / 2 - center.left - center.width / 2);
      if (delta < distance) { best = dest.children[i]; distance = delta; }
    }
    return best;
  }

  function handleArrow(key) {
    const tile = document.activeElement;
    if (!container.contains(tile) || !tile.classList.contains("tile")) {
      focusFirst();
      return { moved: true, exitTop: false };
    }
    const next = neighbour(tile, key);
    if (next) focusEl(next);
    const exitTop = !next && key === "ArrowUp";
    if (exitTop) onExitTop();
    return { moved: !!next, exitTop: exitTop };
  }

  function renderSection(sec) {
    var wrap = document.createElement("div");
    wrap.className = "home-section";
    wrap.dataset.section = sec.key;
    var h = document.createElement("h2");
    h.className = "home-section__title";
    h.textContent = sec.title;
    wrap.appendChild(h);
    // "grid" sections wrap into multiple rows (e.g. Popular); default is a
    // single horizontal scroll row (per-channel). Spatial nav handles both.
    var isGrid = sec.layout === "grid";
    var row = document.createElement("div");
    row.className = isGrid ? "home-grid" : "home-row";
    if (sec.kind === "channel") {
      channelRows.set(row, sec);
      appendChannelBatch(row);
      // A feed refresh can rebuild the row while a later batch has focus.
      if (lastSection === sec.key && lastId) {
        const selected = sec.videos.findIndex(function (v) { return v.id === lastId; });
        while (row.children.length <= selected && channelRows.has(row)) appendChannelBatch(row);
      }
      if (channelRows.has(row)) row.addEventListener("scroll", onRowScroll, { passive: true });
    } else {
      appendTiles(row, sec.kind, sec.videos.slice(0, sec.cap || rowCap));
    }
    wrap.appendChild(row);
    return wrap;
  }

  function onRowScroll(event) {
    const row = event.currentTarget;
    if (row.scrollWidth - row.scrollLeft <= row.clientWidth * 1.5) appendChannelBatch(row);
  }

  function appendChannelBatch(row) {
    const sec = channelRows.get(row);
    if (!sec) return;
    const start = row.children.length;
    appendTiles(row, sec.kind, sec.videos.slice(start, start + rowCap));
    if (row.children.length >= sec.videos.length) {
      channelRows.delete(row);
      row.removeEventListener("scroll", onRowScroll);
    }
  }

  function appendTiles(row, kind, list) {
    var html = "";
    for (var i = 0; i < list.length; i++) html += buildTile(list[i]);
    var tmp = document.createElement("div");
    tmp.innerHTML = html;
    var nodes = tmp.querySelectorAll(".tile");
    for (var j = 0; j < nodes.length; j++) {
      var v = list[j];
      wireTile(nodes[j], v, kind);
      // Continue-watching progress bar (only when we know a position+duration).
      if (kind === "continue" && v && v.__progress > 0) {
        var bar = document.createElement("div");
        bar.className = "tile__progress";
        var fill = document.createElement("div");
        fill.className = "tile__progress-fill";
        fill.style.width = Math.max(3, Math.min(100, Math.round(v.__progress * 100))) + "%";
        bar.appendChild(fill);
        var thumb = nodes[j].querySelector(".tile__thumb");
        if (thumb) thumb.appendChild(bar);
      }
      row.appendChild(nodes[j]);
    }
  }

  // Mount channel rows in small groups. Remote navigation can request the
  // next group synchronously even before the scroll event is delivered.
  function appendMore() {
    if (!remaining.length || !container.querySelector(".home-section")) return;
    const fragment = document.createDocumentFragment();
    remaining.splice(0, 3).forEach(function (sec) { fragment.appendChild(renderSection(sec)); });
    container.appendChild(fragment);
  }
  container.addEventListener("scroll", function () {
    if (remaining.length && container.scrollHeight - container.scrollTop < container.clientHeight * 2) appendMore();
  }, {passive:true});

  function setSections(sections) {
    container.innerHTML = "";
    remaining = (sections || []).filter(function (sec) { return sec && sec.videos && sec.videos.length; });
    const previous = remaining.findIndex(function (sec) { return sec.key === lastSection; });
    const popular = remaining.findIndex(function (sec) { return sec.key === "popular"; });
    const initial = Math.max(3, previous + 1, popular + 2);
    remaining.splice(0, initial).forEach(function (sec) { container.appendChild(renderSection(sec)); });
    container.scrollTop = 0;
  }

  function updateContinue(section) {
    const old = container.querySelector('[data-section="continue"]');
    if (!section.videos.length) {
      if (old) old.remove();
      return;
    }
    const next = renderSection(section);
    if (old) container.replaceChild(next, old);
    else container.insertBefore(next, container.firstChild);
  }

  return { setSections, updateContinue, focusFirst, refocus, handleArrow };
}
