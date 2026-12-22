// Popularity-weighted feed ordering. Surfaces a channel's high-view videos
// first, but randomizes the order on every call so the feed stays fresh
// (and re-shuffles instantly on Refresh). Pure — no DOM, no network.
import { interleaveChannels } from "./api-core.js";

// Efraimidis–Spirakis weighted shuffle: each item gets sort key
// rand^(1/weight); higher weight (views) → key closer to 1 → ranks higher,
// while the random base keeps the order different every call.
export function weightedShuffleByViews(videos, randFn) {
  const rand = randFn || Math.random;
  const list = (videos || []).slice();
  const keyed = list.map(function (v) {
    const views = v && v.viewCount > 0 ? v.viewCount : 1;
    let r = rand();
    if (!(r > 0)) r = 0.000001; // guard log(0)
    const key = Math.pow(r, 1 / views);
    return { v: v, key: key };
  });
  keyed.sort(function (a, b) { return b.key - a.key; });
  return keyed.map(function (k) { return k.v; });
}

// Build the displayed feed from per-channel pools: rank each pool by
// popularity (randomized), interleave channels round-robin, cap to limit.
export function buildFeed(pools, opts) {
  const o = opts || {};
  const rand = o.randFn || Math.random;
  const limit = o.limit || 0;
  const ranked = (pools || []).map(function (pool) {
    return weightedShuffleByViews(pool, rand);
  });
  const merged = interleaveChannels(ranked, rand);
  return limit > 0 ? merged.slice(0, limit) : merged;
}
