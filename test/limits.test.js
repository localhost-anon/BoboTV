// test/limits.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defaultConfig, resetIfNewDay, accrue, evaluate, minutesUntilLimit,
  grantOverride, localDate, hhmmToMinutes
} from "../js/limits.js";

// Fixed clock helpers (local time of the test runner). Build dates explicitly.
function at(y, mo, d, h, mi) { return new Date(y, mo - 1, d, h, mi, 0, 0); }

test("defaultConfig matches the agreed defaults", () => {
  assert.deepEqual(defaultConfig(), { budgetMin: 180, bedtime: "22:00", overrideMin: 15, bedtimeEnabled: true });
});

test("hhmmToMinutes parses HH:MM", () => {
  assert.equal(hhmmToMinutes("22:00"), 1320);
  assert.equal(hhmmToMinutes("09:30"), 570);
});

test("resetIfNewDay zeroes usage when the date changes", () => {
  const u = { date: "2026-06-19", usedMin: 100, grantedMin: 30 };
  const out = resetIfNewDay(u, at(2026, 6, 20, 8, 0));
  assert.equal(out.date, localDate(at(2026, 6, 20, 8, 0)));
  assert.equal(out.usedMin, 0);
  assert.equal(out.grantedMin, 0);
});

test("resetIfNewDay leaves usage intact on the same day", () => {
  const today = localDate(at(2026, 6, 20, 8, 0));
  const u = { date: today, usedMin: 100, grantedMin: 30 };
  const out = resetIfNewDay(u, at(2026, 6, 20, 9, 0));
  assert.equal(out.usedMin, 100);
  assert.equal(out.grantedMin, 30);
});

test("accrue adds elapsed minutes", () => {
  assert.equal(accrue({ usedMin: 10 }, 0.5).usedMin, 10.5);
});

test("evaluate: budget reached at exactly the limit", () => {
  const cfg = defaultConfig();
  const today = localDate(at(2026, 6, 20, 10, 0));
  const u = { date: today, usedMin: 180, grantedMin: 0 };
  assert.deepEqual(evaluate(cfg, u, at(2026, 6, 20, 10, 0)), { blocked: true, reason: "budget" });
});

test("evaluate: under budget and before bedtime is not blocked", () => {
  const cfg = defaultConfig();
  const today = localDate(at(2026, 6, 20, 10, 0));
  const u = { date: today, usedMin: 30, grantedMin: 0 };
  assert.deepEqual(evaluate(cfg, u, at(2026, 6, 20, 10, 0)), { blocked: false, reason: null });
});

test("evaluate: bedtime cutoff blocks even with budget left", () => {
  const cfg = defaultConfig();
  const today = localDate(at(2026, 6, 20, 22, 0));
  const u = { date: today, usedMin: 5, grantedMin: 0 };
  assert.deepEqual(evaluate(cfg, u, at(2026, 6, 20, 22, 0)), { blocked: true, reason: "bedtime" });
});

test("evaluate: bedtime wins when both are hit (first/strictest)", () => {
  const cfg = defaultConfig();
  const today = localDate(at(2026, 6, 20, 22, 30));
  const u = { date: today, usedMin: 200, grantedMin: 0 };
  assert.equal(evaluate(cfg, u, at(2026, 6, 20, 22, 30)).reason, "bedtime");
});

test("evaluate: bedtime is skipped when bedtimeEnabled is false", () => {
  const cfg = Object.assign(defaultConfig(), { bedtimeEnabled: false });
  const today = localDate(at(2026, 6, 20, 22, 30));
  const u = { date: today, usedMin: 10, grantedMin: 0 };
  assert.deepEqual(evaluate(cfg, u, at(2026, 6, 20, 22, 30)), { blocked: false, reason: null });
});

test("grantOverride opens a timed window at the budget limit", () => {
  const cfg = defaultConfig();
  const today = localDate(at(2026, 6, 20, 10, 0));
  let u = { date: today, usedMin: 180, grantedMin: 0 };
  u = grantOverride(u, cfg, at(2026, 6, 20, 10, 0));
  assert.equal(minutesUntilLimit(cfg, u, at(2026, 6, 20, 10, 0)), 15);
  assert.deepEqual(evaluate(cfg, u, at(2026, 6, 20, 10, 0)), { blocked: false, reason: null });
});

test("a grant cannot bypass bedtime", () => {
  const cfg = defaultConfig();
  const late = at(2026, 6, 20, 22, 5);
  const u = grantOverride({ date: localDate(late), usedMin: 180, grantedMin: 0 }, cfg, late);
  assert.deepEqual(evaluate(cfg, u, late), { blocked: true, reason: "bedtime" });
  assert.equal(minutesUntilLimit(cfg, u, late), 0);
});

test("a budget grant stops at bedtime", () => {
  const cfg = defaultConfig();
  const start = at(2026, 6, 20, 21, 50);
  const u = grantOverride({ date: localDate(start), usedMin: 180, grantedMin: 0 }, cfg, start);
  assert.equal(minutesUntilLimit(cfg, u, start), 10);
  assert.equal(evaluate(cfg, u, at(2026, 6, 20, 21, 59)).blocked, false);
  assert.equal(evaluate(cfg, u, at(2026, 6, 20, 22, 0)).reason, "bedtime");
});

test("minutesUntilLimit returns minutes to the nearest limit", () => {
  const cfg = defaultConfig();
  const today = localDate(at(2026, 6, 20, 21, 30));
  // 30 min to bedtime; budget would allow 150 more -> nearest is 30.
  const u = { date: today, usedMin: 30, grantedMin: 0 };
  assert.equal(minutesUntilLimit(cfg, u, at(2026, 6, 20, 21, 30)), 30);
});

test("a grant lasts exactly 15 wall-clock minutes across restart, regardless of budget", () => {
  const start = at(2026, 6, 20, 12, 5);
  const cfg = defaultConfig();
  for (const usedMin of [30, 165, 170, 180, 203]) {
    const u = grantOverride({ date: localDate(start), usedMin, grantedMin: 0 }, cfg, start);
    const reloaded = JSON.parse(JSON.stringify(u));
    assert.equal(minutesUntilLimit(cfg, reloaded, start), 15);
    assert.equal(evaluate(cfg, reloaded, new Date(+start + 899999)).blocked, false);
    assert.equal(evaluate(cfg, reloaded, new Date(+start + 900000)).reason, usedMin >= 180 ? "budget" : null);
    assert.equal(reloaded.usedMin, usedMin);
  }
});

test("a custom budget grant expires even when the app was closed", () => {
  const start = at(2026, 6, 20, 12, 0);
  const cfg = { ...defaultConfig(), overrideMin: 5 };
  const u = grantOverride({ usedMin: 180 }, cfg, start);
  assert.equal(minutesUntilLimit(cfg, u, start), 5);
  assert.equal(evaluate(cfg, u, new Date(+start + 300000)).reason, "budget");
});

test("disabled bedtime never creates a warning and stale grants cannot bypass bedtime", () => {
  const now = at(2026, 6, 20, 22, 1);
  const cfg = defaultConfig();
  const u = { usedMin: 30, grantedMin: 15 };
  assert.equal(minutesUntilLimit({ ...cfg, bedtimeEnabled: false }, u, now), 150);
  assert.equal(evaluate(cfg, u, now).reason, "bedtime");
});
