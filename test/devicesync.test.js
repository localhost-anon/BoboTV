import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeDeviceData, mergeUsage, pullDeviceData, pushDeviceData, SYNCED_KEY } from "../js/devicesync.js";

function memStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}
const fav = (id, t) => ({ video: { id }, savedAt: t });
const prog = (id, t) => ({ video: { id }, positionSeconds: 5, updatedAt: t });

test("today's minutes take the larger value; a newer day wins", () => {
  assert.deepEqual(mergeUsage({ date: "2026-12-22", usedMin: 10, grantedMin: 0 }, { date: "2026-12-22", usedMin: 40, grantedMin: 15 }),
    { date: "2026-12-22", usedMin: 40, grantedMin: 15 });
  assert.deepEqual(mergeUsage({ date: "2026-12-22", usedMin: 1, grantedMin: 0 }, { date: "2026-12-21", usedMin: 99, grantedMin: 0 }).usedMin, 1);
  assert.equal(mergeUsage(null, { date: "2026-12-22", usedMin: 3 }).usedMin, 3);
});

test("the first sync merges favorites and progress; later syncs keep the local copy", () => {
  const local = { saved: [fav("a", 2)], progress: [prog("p", 1)] };
  const remote = { saved: [fav("b", 3), fav("a", 1)], progress: [prog("q", 5)] };
  const first = mergeDeviceData(local, remote, true);
  assert.deepEqual(first.saved.map((e) => e.video.id), ["b", "a"]);
  assert.deepEqual(first.progress.map((e) => e.video.id), ["q", "p"]);
  const later = mergeDeviceData(local, remote, false);
  assert.deepEqual(later.saved.map((e) => e.video.id), ["a"], "a removed favorite stays removed");
});

test("a reinstall gets its favorites, progress and minutes back from the server", async () => {
  const storage = memStorage();
  const remote = { saved: [fav("x", 1)], progress: [prog("y", 2)], usage: { date: "2026-12-22", usedMin: 50, grantedMin: 0 } };
  assert.equal(await pullDeviceData(storage, async () => remote), true);
  assert.equal(JSON.parse(storage.getItem("bobotv.saved"))[0].video.id, "x");
  assert.equal(JSON.parse(storage.getItem("bobotv.usage")).usedMin, 50);
  let sent = null;
  assert.equal(await pushDeviceData(storage, async (d) => { sent = d; return true; }, 9), true);
  assert.equal(sent.updatedAt, 9);
  assert.equal(storage.getItem(SYNCED_KEY), "true");
  assert.equal(await pullDeviceData(storage, async () => null), false, "offline: no change");
});
