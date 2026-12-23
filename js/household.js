// The local household is the working copy. Keep the pre-edit state until the
// server confirms the write. A retry can then preserve unrelated remote edits.
import { readState, writeState, isEmptyState } from "./store.js";

const PENDING = "bobotv.pendingHousehold";
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

function mergeList(base, local, remote) {
  function byId(list) {
    return new Map(list.map(function (v) { return [typeof v === "string" ? v : v.id, v]; }));
  }
  const before = byId(base);
  const after = byId(local);
  const out = byId(remote);
  before.forEach(function (_, id) { if (!after.has(id)) out.delete(id); });
  after.forEach(function (value, id) {
    if (!same(value, before.get(id))) out.set(id, value);
  });
  return Array.from(out.values());
}

function merge(base, local, remote) {
  const result = {};
  ["added", "hidden", "blockedVideos"].forEach(function (key) {
    result[key] = mergeList(base[key], local[key], remote[key]);
  });
  result.limits = same(base.limits, local.limits) ? remote.limits || local.limits : local.limits;
  const keywords = same(base.keywords, local.keywords) ? remote.keywords || local.keywords : local.keywords;
  if (keywords) result.keywords = keywords;
  return result;
}

export function createHousehold(storage, load, save) {
  let base = readState(storage);
  let pending = false;
  const saved = storage.getItem(PENDING);
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (parsed && [parsed.added, parsed.hidden, parsed.blockedVideos].every(Array.isArray)) {
        base = parsed;
        pending = true;
      }
    } catch (e) { /* Ignore an unreadable retry marker. */ }
  }
  let version = 0;
  let writes = Promise.resolve();

  function markPending() {
    try { storage.setItem(PENDING, JSON.stringify(base)); }
    catch (e) { /* Still attempt the write and retry in memory if storage is full. */ }
  }

  function persist() {
    const revision = ++version;
    pending = true;
    markPending();
    const snapshot = readState(storage);
    writes = writes.then(async function () {
      const ok = await save(snapshot);
      if (ok) {
        base = snapshot;
        if (revision === version) {
          storage.removeItem(PENDING);
          pending = false;
        } else {
          markPending();
        }
      }
      return ok;
    }).catch(function () { return false; });
    return writes;
  }

  async function reconcile() {
    const revision = version;
    await writes;
    const remote = await load().catch(function () { return null; });
    // Never apply a GET that started before a more recent local edit.
    if (revision !== version || !remote) return false;
    const local = readState(storage);
    if (isEmptyState(remote)) {
      if (pending || !isEmptyState(local)) return persist();
      return true;
    }
    const next = pending ? merge(base, local, remote) : remote;
    if (!same(next, local)) writeState(storage, next);
    if (pending) {
      base = remote;
      return persist();
    }
    base = readState(storage);
    return true;
  }
  return { persist: persist, reconcile: reconcile, pending: function () { return pending; } };
}
