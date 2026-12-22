// Copy to config/runtime.js (git-ignored) for local testing. deploy-web.sh
// writes the real file from environment variables at deploy time:
//   BOBOTV_LEGACY_STORAGE_PREFIX - optional; copy saved data from an older prefix
globalThis.BOBOTV_RUNTIME = {
  legacyStoragePrefix: ""
};
