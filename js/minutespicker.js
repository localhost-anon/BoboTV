// js/minutespicker.js
// On-screen ▲/▼ stepper for the parent Settings daily-minutes budget (TV remote
// friendly). Same look as the bedtime spinner; steps by 15 minutes, no wrap.
// Pure helpers are unit-tested; buildMinutesStepper renders DOM.
import { defaultConfig } from "./limits.js";

const STEP = 15;
const MIN = 15;
const MAX = 1440;

function snapStep(n) {
  return n - (n % STEP);
}

// Step the budget by 15 in direction dir (+1/-1), clamped to [15, 1440].
// Off-grid values snap to the nearest multiple of 15 in the arrow's direction.
export function stepBudget(min, dir) {
  var next;
  if (min % STEP !== 0) {
    next = dir > 0 ? Math.ceil(min / STEP) * STEP : Math.floor(min / STEP) * STEP;
  } else {
    next = min + dir * STEP;
  }
  if (next < MIN) return MIN;
  if (next > MAX) return MAX;
  return next;
}

// Coerce a value to a valid daily-minutes integer in 1..1440 (Save backstop).
export function clampMinutes(str) {
  const n = parseInt(str, 10);
  if (!(n > 0)) return defaultConfig().budgetMin;
  if (n > MAX) return MAX;
  return n;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

// Both pointer and remote use the same 15-minute grid.
export function sliderMinutes(fraction) {
  var raw = MIN + Math.max(0, Math.min(1, fraction)) * (MAX - MIN);
  return Math.round(raw / STEP) * STEP;
}

export function sliderPct(min) {
  var f = (min - MIN) / (MAX - MIN);
  if (f < 0) f = 0;
  if (f > 1) f = 1;
  return f * 100;
}

// Render a daily-minutes control: a hero number + a visual slider with scale
// labels, driven by ◀/▶ arrows (TV-remote / D-pad friendly — a native range
// input would fight the dashboard's arrow-key spatial nav). opts:
//   value:    initial value (the saved budgetMin)
//   onChange: called with the new integer on every arrow press
export function buildMinutesStepper(opts) {
  const onChange = opts.onChange || function () {};
  var minutes = clampMinutes(String(opts.value));
  if (minutes % STEP !== 0) minutes = snapStep(minutes) < MIN ? MIN : snapStep(minutes);

  const wrap = el("div", "mstep");

  // Hero number.
  const big = el("div", "mstep__big");
  const num = el("span", "mstep__num", "");
  big.appendChild(num);
  big.appendChild(el("span", "mstep__unit", "min"));
  wrap.appendChild(big);

  // Slider row: [ − ] [ track (fill + visual knob) ] [ + ]. The − / + buttons
  // are the control — clear, focusable D-pad targets for the TV remote. The
  // knob is a non-focusable visual indicator. Click-on-track works for
  // mouse/touch as a bonus.
  const row = el("div", "msld__row");
  const minus = el("button", "msld__btn", "−");
  const plus = el("button", "msld__btn", "+");
  const track = el("div", "msld__track");
  const fill = el("div", "msld__fill");
  const knob = el("div", "msld__knob");
  track.appendChild(fill);
  track.appendChild(knob);
  row.appendChild(minus);
  row.appendChild(track);
  row.appendChild(plus);
  wrap.appendChild(row);

  // Scale labels.
  const scale = el("div", "msld__scale");
  scale.appendChild(el("span", null, "15 MIN"));
  scale.appendChild(el("span", null, "12 HR"));
  scale.appendChild(el("span", null, "24 HR"));
  wrap.appendChild(scale);

  function refresh() {
    num.textContent = String(minutes);
    var p = sliderPct(minutes);
    fill.style.width = p + "%";
    knob.style.left = p + "%";
  }
  function bump(dir) { minutes = stepBudget(minutes, dir); refresh(); onChange(minutes); }
  refresh();

  minus.addEventListener("click", function () { bump(-1); });
  plus.addEventListener("click", function () { bump(1); });
  track.addEventListener("click", function (e) {
    var r = track.getBoundingClientRect();
    if (r.width <= 0) return;
    var f = (e.clientX - r.left) / r.width;
    minutes = sliderMinutes(f);
    refresh(); onChange(minutes);
  });

  return wrap;
}
