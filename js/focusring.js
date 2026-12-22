// js/focusring.js
// The ONE shared focus ring for the kid screens (Home tiles, topbar buttons,
// Browse picker and grid). The ring is a fixed element that moves with
// `transform` only. Its size changes only when the target size changes.
// Styles: css/orbit.css .bt-focus-ring.
// The cards themselves must not animate. On the TV (Chromium 76) a transform
// transition on a card adds about 70 ms to every focus move, so the card lift
// is instant and this ring's glide is the only focus animation.
import { ringBox } from "./spatial.js";

const TARGETS = "#feed .tile, #browse .tile, #browse .browse__card, .topbar .parents-btn";
const SCROLLERS = ".feed, .browse__picker";

export function initFocusRing(host) {
  const ring = document.createElement("div");
  ring.className = "bt-focus-ring";
  ring.setAttribute("aria-hidden", "true");
  host.appendChild(ring);

  let ringWidth = 0;
  let shown = false;
  let glide = false;
  let frame = 0;
  let width = -1;
  let height = -1;
  let radius = -1;

  // Read the ring width once per viewport size, not once per key press.
  function measure() {
    ringWidth = parseFloat(getComputedStyle(ring).borderTopWidth) || 0;
    width = -1;
    height = -1;
    radius = -1;
  }

  function hide() {
    if (!shown) return;
    shown = false;
    ring.classList.remove("is-on");
    ring.classList.remove("is-gliding");
  }

  function place() {
    frame = 0;
    const move = glide;
    glide = false;
    const el = document.activeElement;
    if (!el || !el.matches || !el.matches(TARGETS)) { hide(); return; }
    const rect = el.getBoundingClientRect();
    if (!rect.width || rect.right <= 0 || rect.left >= window.innerWidth) { hide(); return; }
    // A pointer scroll can move the focused card out of its scroll area.
    const scroller = el.closest(SCROLLERS);
    if (scroller) {
      const area = scroller.getBoundingClientRect();
      if (rect.bottom <= area.top || rect.top >= area.bottom) { hide(); return; }
    }
    const card = !el.classList.contains("parents-btn");
    const gap = card ? ringWidth : Math.round(ringWidth / 2);
    const box = ringBox(rect, ringWidth + gap);
    const corner = Math.round(Math.min((parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0) + ringWidth + gap, box.h / 2));
    const resized = box.w !== width || box.h !== height;
    if (resized) {
      width = box.w;
      height = box.h;
      ring.style.width = width + "px";
      ring.style.height = height + "px";
    }
    if (corner !== radius) {
      radius = corner;
      ring.style.borderRadius = radius + "px";
    }
    // Glide only between targets of the same size. Snap in every other case.
    if (move && shown && !resized) ring.classList.add("is-gliding");
    else ring.classList.remove("is-gliding");
    ring.style.transform = "translate3d(" + box.x + "px," + box.y + "px,0)";
    if (!shown) {
      shown = true;
      ring.classList.add("is-on");
    }
  }

  // One placement per frame. A focus move and the scroll it causes land in
  // the same frame, so the ring glides to the position after the scroll.
  function schedule() {
    if (!frame) frame = requestAnimationFrame(place);
  }

  measure();
  document.addEventListener("focusin", function () { glide = true; schedule(); });
  document.addEventListener("focusout", schedule);
  document.addEventListener("scroll", schedule, { capture: true, passive: true });
  window.addEventListener("resize", function () { measure(); schedule(); });
  // A feed refresh or a Browse re-render removes the focused card without a
  // blur event.
  const observer = new MutationObserver(schedule);
  ["feed", "browse"].forEach(function (id) {
    const node = document.getElementById(id);
    if (node) observer.observe(node, { childList: true });
  });

  return { sync: schedule };
}
