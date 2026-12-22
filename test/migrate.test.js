import { test } from "node:test";
import assert from "node:assert/strict";
import { migrateStorage, STORAGE_PREFIX } from "../js/migrate.js";
import { runtimeConfig } from "../js/runtime.js";

function memoryStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] || null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    dump() { return Object.fromEntries(map); }
  };
}

test("migrateStorage copies keys from the legacy prefix to bobotv.", () => {
  const s = memoryStorage({ "old.added": "[1]", "old.usage": "{}", "other.x": "1" });
  assert.equal(migrateStorage(s, "old"), 2);
  assert.equal(s.getItem(STORAGE_PREFIX + "added"), "[1]");
  assert.equal(s.getItem(STORAGE_PREFIX + "usage"), "{}");
  assert.equal(s.getItem("bobotv.x"), null, "keys with another prefix are not touched");
});

test("migrateStorage never overwrites an existing bobotv. key", () => {
  const s = memoryStorage({ "old.added": "[\"old\"]", "bobotv.added": "[\"new\"]" });
  assert.equal(migrateStorage(s, "old."), 0);
  assert.equal(s.getItem("bobotv.added"), "[\"new\"]");
});

test("migrateStorage keeps the old keys and is safe to run twice", () => {
  const s = memoryStorage({ "old.saved": "[]" });
  migrateStorage(s, "old");
  assert.equal(migrateStorage(s, "old"), 0);
  assert.equal(s.getItem("old.saved"), "[]");
});

test("migrateStorage does nothing without a legacy prefix or storage", () => {
  const s = memoryStorage({ "old.added": "[]" });
  assert.equal(migrateStorage(s, ""), 0);
  assert.equal(migrateStorage(null, "old"), 0);
  assert.equal(migrateStorage(s, "bobotv"), 0);
  assert.deepEqual(s.dump(), { "old.added": "[]" });
});

test("migrateStorage survives a storage that throws", () => {
  const broken = { get length() { throw new Error("blocked"); } };
  assert.equal(migrateStorage(broken, "old"), 0);
});

test("runtimeConfig reads deploy-time settings and defaults to empty strings", () => {
  const saved = globalThis.BOBOTV_RUNTIME;
  try {
    delete globalThis.BOBOTV_RUNTIME;
    assert.deepEqual(runtimeConfig(), { legacyStoragePrefix: "" });
    globalThis.BOBOTV_RUNTIME = { legacyStoragePrefix: "old", junk: 1 };
    assert.deepEqual(runtimeConfig(), { legacyStoragePrefix: "old" });
    globalThis.BOBOTV_RUNTIME = { legacyStoragePrefix: 5 };
    assert.deepEqual(runtimeConfig(), { legacyStoragePrefix: "" });
  } finally {
    globalThis.BOBOTV_RUNTIME = saved;
  }
});
