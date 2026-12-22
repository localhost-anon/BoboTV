// Deploy-time settings. The deploy script writes config/runtime.js (git-ignored)
// from environment variables; it sets globalThis.BOBOTV_RUNTIME before the app
// modules load. The app needs no secret here: each device signs its own
// requests (js/identity.js).
export function runtimeConfig() {
  var g = typeof globalThis !== "undefined" ? globalThis : {};
  var r = (g && g.BOBOTV_RUNTIME) || {};
  return {
    legacyStoragePrefix: typeof r.legacyStoragePrefix === "string" ? r.legacyStoragePrefix : ""
  };
}
