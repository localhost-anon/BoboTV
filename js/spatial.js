const arrowKeys = ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"];

export function arrowDirection(event) {
  if (arrowKeys.includes(event.key)) return event.key;
  return arrowKeys[event.keyCode - 37];
}

// Pure geometric "nearest focusable control in arrow direction" for D-pad
// navigation. No DOM — callers pass measured rects so this stays testable.
export function nextByDirection(rects, currentIndex, key) {
  if (!rects || currentIndex < 0 || currentIndex >= rects.length) return currentIndex;
  if (key !== "ArrowUp" && key !== "ArrowDown" && key !== "ArrowLeft" && key !== "ArrowRight") return currentIndex;
  const cur = rects[currentIndex];
  const cx = cur.x + cur.w / 2;
  const cy = cur.y + cur.h / 2;
  let best = currentIndex;
  let bestScore = Infinity;
  for (let i = 0; i < rects.length; i++) {
    if (i === currentIndex) continue;
    const r = rects[i];
    const dx = (r.x + r.w / 2) - cx;
    const dy = (r.y + r.h / 2) - cy;
    let inDir = false;
    let primary = 0;
    let cross = 0;
    if (key === "ArrowRight") { inDir = dx > 1; primary = dx; cross = Math.abs(dy); }
    else if (key === "ArrowLeft") { inDir = dx < -1; primary = -dx; cross = Math.abs(dy); }
    else if (key === "ArrowDown") { inDir = dy > 1; primary = dy; cross = Math.abs(dx); }
    else if (key === "ArrowUp") { inDir = dy < -1; primary = -dy; cross = Math.abs(dx); }
    if (!inDir) continue;
    const score = primary + cross * 2;
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best;
}

// The box of the shared focus ring around a focused element. `rect` is the
// element's getBoundingClientRect and `pad` is the space between the element
// edge and the ring's outer edge.
export function ringBox(rect, pad) {
  return {
    x: Math.round(rect.left - pad),
    y: Math.round(rect.top - pad),
    w: Math.round(rect.width + pad * 2),
    h: Math.round(rect.height + pad * 2)
  };
}
