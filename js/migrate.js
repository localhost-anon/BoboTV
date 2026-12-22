// One-time copy of saved data from an earlier storage prefix to "bobotv.".
// The earlier prefix comes only from deploy-time config, so a fresh install
// with no legacy prefix does nothing. An existing "bobotv." key always wins:
// the copy never overwrites it. Old keys stay in place (safe to re-run).
export var STORAGE_PREFIX = "bobotv.";

export function migrateStorage(storage, legacyPrefix) {
  if (!storage || !legacyPrefix) return 0;
  var from = legacyPrefix.charAt(legacyPrefix.length - 1) === "." ? legacyPrefix : legacyPrefix + ".";
  if (from === STORAGE_PREFIX) return 0;
  var keys = [];
  try {
    for (var i = 0; i < storage.length; i++) {
      var k = storage.key(i);
      if (k && k.indexOf(from) === 0) keys.push(k);
    }
  } catch (e) { return 0; }
  var copied = 0;
  for (var j = 0; j < keys.length; j++) {
    var target = STORAGE_PREFIX + keys[j].slice(from.length);
    try {
      if (storage.getItem(target) !== null) continue;
      var value = storage.getItem(keys[j]);
      if (value === null) continue;
      storage.setItem(target, value);
      copied++;
    } catch (e) { /* storage full or blocked: keep going */ }
  }
  return copied;
}
