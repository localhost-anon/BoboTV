import { test } from "node:test";
import assert from "node:assert/strict";
import { createLongPress, bindTilePress } from "../js/longpress.js";

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

test("createLongPress emits short press when released before threshold", async () => {
  const events = [];
  const lp = createLongPress({
    thresholdMs: 20,
    onShortPress: function () { events.push("short"); },
    onLongPress: function () { events.push("long"); }
  });
  lp.down();
  await wait(5);
  lp.up();
  await wait(30);
  assert.deepEqual(events, ["short"]);
});

test("createLongPress emits long press once after threshold", async () => {
  const events = [];
  const lp = createLongPress({
    thresholdMs: 20,
    onShortPress: function () { events.push("short"); },
    onLongPress: function () { events.push("long"); }
  });
  lp.down();
  await wait(30);
  lp.up();
  assert.deepEqual(events, ["long"]);
});

test("createLongPress cancel clears the pending press", async () => {
  const events = [];
  const lp = createLongPress({
    thresholdMs: 20,
    onShortPress: function () { events.push("short"); },
    onLongPress: function () { events.push("long"); }
  });
  lp.down();
  lp.cancel();
  await wait(30);
  assert.deepEqual(events, []);
});

test("tile swipes cancel playback and holds, even after reversing direction", async () => {
  const tile = new EventTarget();
  const events = [];
  bindTilePress(tile, {
    thresholdMs: 20,
    onShortPress: () => events.push("play"),
    onLongPress: () => events.push("hold")
  });
  function send(type, x = 0, y = 0) {
    tile.dispatchEvent(Object.assign(new Event(type), {
      pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, clientX: x, clientY: y
    }));
  }
  send("pointerdown");
  send("pointermove", 0, 40);
  await wait(30);
  send("pointerup");
  send("pointerdown");
  send("pointerup", 20);
  send("pointerdown");
  send("pointercancel");
  send("pointerup");
  assert.deepEqual(events, []);
  send("pointerdown");
  send("pointerup", 2, 3);
  send("mousedown");
  send("mouseup");
  assert.deepEqual(events, ["play"]);
  send("pointerdown");
  await wait(30);
  send("pointerup");
  assert.deepEqual(events, ["play", "hold"]);
});
