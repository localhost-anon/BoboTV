// Runs before js/app.js (module scripts execute in document order), so every
// later read of saved data sees the migrated keys.
import { runtimeConfig } from "./runtime.js";
import { migrateStorage } from "./migrate.js";

try {
  migrateStorage(window.localStorage, runtimeConfig().legacyStoragePrefix);
} catch (e) { /* no storage: nothing to migrate */ }
