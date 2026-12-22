// js/stillwatching.js
// Pure counter for the "Are you still watching?" guard. The player calls
// onAdvance() on each auto-advance; after `n` in a row with no manual pick we
// fire onPrompt() once (latched until reset()).
export function createStillWatching(opts) {
  var n = (opts && opts.n) || 3;
  var onPrompt = (opts && opts.onPrompt) || function () {};
  var count = 0;
  var prompted = false;

  function onAdvance() {
    if (prompted) return;
    count = count + 1;
    if (count >= n) { prompted = true; onPrompt(); }
  }
  function onManualPick() { count = 0; prompted = false; }
  function reset() { count = 0; prompted = false; }
  return {
    onAdvance: onAdvance,
    onManualPick: onManualPick,
    reset: reset,
    count: function () { return count; }
  };
}
