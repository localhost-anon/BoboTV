// js/timepicker.js
// On-screen HH:MM spinner for the parent Settings bedtime (TV remote friendly).
// Pure helpers are unit-tested; buildTimePicker renders DOM.
import { defaultConfig } from "./limits.js";

const MIN_STEP = 5;

function snap5(m) {
  return m - (m % MIN_STEP);
}

// Step the hour by dir (+1/-1), wrapping 0..23.
export function stepHour(h, dir) {
  return ((h + dir) % 24 + 24) % 24;
}

// Step the minute by 5 in direction dir (+1/-1), wrapping 0..55.
// For an off-grid value, an arrow snaps to the nearest multiple of 5 in that
// direction (up→next higher, down→next lower) rather than skipping a step.
export function stepMinute(m, dir) {
  if (m % MIN_STEP !== 0) {
    if (dir > 0) return (Math.ceil(m / MIN_STEP) * MIN_STEP) % 60;
    return Math.floor(m / MIN_STEP) * MIN_STEP;
  }
  return ((m + dir * MIN_STEP) % 60 + 60) % 60;
}

function pad2(n) {
  return n < 10 ? "0" + n : "" + n;
}

export function formatHHMM(h, m) {
  return pad2(h) + ":" + pad2(m);
}

// Parse "HH:MM" to {h, m}, snapping minutes to a multiple of 5.
// Invalid / out-of-range input falls back to the default bedtime.
export function parseHHMM(str) {
  const s = str || "";
  if (/^[0-2][0-9]:[0-5][0-9]$/.test(s)) {
    const h = parseInt(s.slice(0, 2), 10);
    const m = parseInt(s.slice(3, 5), 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return { h: h, m: snap5(m) };
    }
  }
  const def = defaultConfig().bedtime;
  return { h: parseInt(def.slice(0, 2), 10), m: parseInt(def.slice(3, 5), 10) };
}

// Step a whole "HH:MM" time by dir*MIN_STEP minutes, wrapping across midnight.
export function stepTime(h, m, dir) {
  var total = ((h * 60 + m + dir * MIN_STEP) % 1440 + 1440) % 1440;
  return { h: Math.floor(total / 60), m: total % 60 };
}

// 12-hour display parts for an h/m: { time: "8:00", ap: "PM" }.
export function to12h(h, m) {
  var ap = h >= 12 ? "PM" : "AM";
  var hr = h % 12; if (hr === 0) hr = 12;
  return { time: pad2(hr) + ":" + pad2(m), ap: ap };
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

// Render a bedtime control: [ − ]  8:00 / PM  [ + ] (matches the design).
// Stepping moves the whole time by MIN_STEP minutes. opts:
//   value:    initial "HH:MM" string (the saved bedtime)
//   onChange: called with the new "HH:MM" (24h) string on every press
export function buildTimePicker(opts) {
  const onChange = opts.onChange || function () {};
  const start = parseHHMM(opts.value);
  let h = start.h;
  let m = start.m;

  const wrap = el("div", "ptime");
  const minus = el("button", "ptime__btn", "−");
  const plus = el("button", "ptime__btn", "+");
  const display = el("div", "ptime__display");
  const timeEl = el("div", "ptime__time", "");
  const apEl = el("div", "ptime__ap", "");
  display.appendChild(timeEl);
  display.appendChild(apEl);

  function refresh() {
    var p = to12h(h, m);
    timeEl.textContent = p.time;
    apEl.textContent = p.ap;
  }
  refresh();
  function bump(dir) { var n = stepTime(h, m, dir); h = n.h; m = n.m; refresh(); onChange(formatHHMM(h, m)); }
  minus.addEventListener("click", function () { bump(-1); });
  plus.addEventListener("click", function () { bump(1); });

  wrap.appendChild(minus);
  wrap.appendChild(display);
  wrap.appendChild(plus);
  return wrap;
}
