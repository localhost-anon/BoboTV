// js/limits.js
// Pure watch-time limits engine: daily minutes budget + bedtime clock cutoff.
// No DOM, no network, no Date.now() — caller injects `now` (a Date).
// Chromium-76 safe: no optional-chaining or nullish operators; uses a && a.b
// and longhand guards only.

export function defaultConfig() {
  return { budgetMin: 180, bedtime: "22:00", overrideMin: 15, bedtimeEnabled: true };
}

export function localDate(now) {
  var y = now.getFullYear();
  var m = now.getMonth() + 1;
  var d = now.getDate();
  var mm = m < 10 ? "0" + m : "" + m;
  var dd = d < 10 ? "0" + d : "" + d;
  return y + "-" + mm + "-" + dd;
}

export function hhmmToMinutes(str) {
  var parts = String(str || "").split(":");
  var h = parseInt(parts[0], 10);
  var m = parseInt(parts[1], 10);
  if (!(h >= 0)) h = 0;
  if (!(m >= 0)) m = 0;
  return h * 60 + m;
}

function nowMinutes(now) {
  return now.getHours() * 60 + now.getMinutes();
}

export function resetIfNewDay(usage, now) {
  var u = usage || { date: "", usedMin: 0, grantedMin: 0 };
  var today = localDate(now);
  if (u.date !== today) {
    return { date: today, usedMin: 0, grantedMin: 0 };
  }
  return u;
}

export function accrue(usage, deltaMin) {
  var u = usage || { usedMin: 0, grantedMin: 0 };
  u.usedMin = (u.usedMin || 0) + deltaMin;
  return u;
}

// A grant is a wall-clock deadline. It never changes the daily allowance.
export function overrideRemaining(usage, now) {
  return Math.max(0, ((usage && usage.overrideUntil || 0) - now.getTime()) / 60000);
}

export function evaluate(config, usage, now) {
  var cfg = config || defaultConfig();
  // Bedtime is final. A grant adds time to the daily budget only.
  if (cfg.bedtimeEnabled !== false && nowMinutes(now) >= hhmmToMinutes(cfg.bedtime)) {
    return { blocked: true, reason: "bedtime" };
  }
  if (overrideRemaining(usage, now) > 0) return { blocked: false, reason: null };
  if ((usage && usage.usedMin || 0) >= cfg.budgetMin) {
    return { blocked: true, reason: "budget" };
  }
  return { blocked: false, reason: null };
}

export function minutesUntilLimit(config, usage, now) {
  var cfg = config || defaultConfig();
  var remaining = overrideRemaining(usage, now) ||
    cfg.budgetMin - (usage && usage.usedMin || 0);
  if (cfg.bedtimeEnabled !== false) {
    remaining = Math.min(remaining, hhmmToMinutes(cfg.bedtime) - nowMinutes(now));
  }
  return Math.max(0, remaining);
}

export function grantOverride(usage, config, now) {
  var minutes = (config || defaultConfig()).overrideMin;
  return Object.assign({}, usage, { grantedMin: 0, overrideUntil: now.getTime() + minutes * 60000 });
}
