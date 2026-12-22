export function createLongPress(opts) {
  var thresholdMs = (opts && opts.thresholdMs) || 550;
  var onShortPress = (opts && opts.onShortPress) || function () {};
  var onLongPress = (opts && opts.onLongPress) || function () {};
  var timer = null;
  var fired = false;

  function clearTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function down() {
    clearTimer();
    fired = false;
    timer = setTimeout(function () {
      timer = null;
      fired = true;
      onLongPress();
    }, thresholdMs);
  }

  function up() {
    if (timer) {
      clearTimer();
      if (!fired) onShortPress();
    }
  }

  function cancel() {
    clearTimer();
    fired = false;
  }

  return { down: down, up: up, cancel: cancel };
}

// Pointer events cover touch, pen and mouse without replaying compatibility
// mouse events after a tap. Leave native panning to the browser.
export function bindTilePress(tile, opts) {
  let keyHeld = false;
  const press = createLongPress({
    thresholdMs: opts && opts.thresholdMs,
    onShortPress: opts && opts.onShortPress,
    onLongPress: function () {
      // A held remote OK keeps sending keydowns after the menu opens. Keep
      // them away from the menu until the key is released.
      if (keyHeld) holdUntilKeyup(tile.ownerDocument);
      if (opts && opts.onLongPress) opts.onLongPress();
    }
  });
  let pointer = null;
  let x, y;
  function cancel() {
    pointer = null;
    press.cancel();
  }
  function moved(e) {
    const dx = e.clientX - x;
    const dy = e.clientY - y;
    return dx * dx + dy * dy >= 8 * 8;
  }
  tile.addEventListener("pointerdown", function (e) {
    if (!e.isPrimary || e.button !== 0) { cancel(); return; }
    pointer = e.pointerId;
    x = e.clientX;
    y = e.clientY;
    press.down();
  });
  tile.addEventListener("pointermove", function (e) {
    if (e.pointerId === pointer && moved(e)) cancel();
  }, { passive: true });
  tile.addEventListener("pointerup", function (e) {
    if (e.pointerId !== pointer) return;
    if (moved(e)) { cancel(); return; }
    pointer = null;
    press.up();
  });
  function interrupted(e) {
    if (e.pointerId === pointer) cancel();
  }
  tile.addEventListener("pointercancel", interrupted);
  tile.addEventListener("pointerleave", interrupted);
  // Android TV WebViews send a second keydown about 400 ms into a held OK
  // without the repeat flag. Count only the first keydown before a keyup,
  // so the hold keeps its timer.
  tile.addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (e.repeat || keyHeld) return;
    keyHeld = true;
    press.down();
  });
  tile.addEventListener("keyup", function (e) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    keyHeld = false;
    press.up();
  });
  tile.addEventListener("blur", function () {
    if (keyHeld) { keyHeld = false; press.cancel(); }
  });
}

// Swallow Enter keydowns on the whole document until the next Enter keyup.
// The options object (not a bare `true`) removes reliably everywhere.
export function holdUntilKeyup(doc) {
  if (!doc || !doc.addEventListener) return;
  var capture = { capture: true };
  function swallow(e) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function release(e) {
    if (e.key !== "Enter") return;
    doc.removeEventListener("keydown", swallow, capture);
    doc.removeEventListener("keypress", swallow, capture);
    doc.removeEventListener("keyup", release, capture);
  }
  doc.addEventListener("keydown", swallow, capture);
  doc.addEventListener("keypress", swallow, capture);
  doc.addEventListener("keyup", release, capture);
}
