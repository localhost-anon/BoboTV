import { test } from "node:test";
import assert from "node:assert/strict";
import { createLongPress, bindTilePress, holdUntilKeyup } from "../js/longpress.js";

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

test("a held OK key opens the menu even when a second keydown arrives without the repeat flag", async () => {
  const tile = new EventTarget();
  const events = [];
  bindTilePress(tile, { thresholdMs: 30, onShortPress: () => events.push("play"), onLongPress: () => events.push("hold") });
  function key(type) { tile.dispatchEvent(Object.assign(new Event(type), { key: "Enter", repeat: false, preventDefault() {} })); }
  key("keydown");
  await wait(15);
  key("keydown"); // Android TV WebView sends this about 400 ms into a hold
  await wait(25);
  key("keyup");
  assert.deepEqual(events, ["hold"]);
  key("keydown");
  key("keyup");
  assert.deepEqual(events, ["hold", "play"]);
  // Focus leaving mid-press drops the pending press.
  key("keydown");
  tile.dispatchEvent(new Event("blur"));
  await wait(40);
  key("keyup");
  assert.deepEqual(events, ["hold", "play"]);
});

test("after a held OK opens the menu, OK keydowns are swallowed until the key is released", async () => {
  const doc = new EventTarget();
  const tile = new EventTarget();
  tile.ownerDocument = doc;
  const menuPresses = [];
  // Like the app, the menu starts listening when it opens.
  bindTilePress(tile, { thresholdMs: 20, onShortPress() {}, onLongPress() {
    doc.addEventListener("keydown", (e) => { if (e.key === "Enter") menuPresses.push("menu"); });
  } });
  function key(target, type) {
    const ev = new Event(type, { cancelable: true });
    ev.key = "Enter";
    target.dispatchEvent(ev);
    return ev;
  }
  key(tile, "keydown");
  await wait(30); // menu opens
  const repeat = key(doc, "keydown"); // the held key keeps repeating on the menu
  assert.equal(repeat.defaultPrevented, true);
  assert.deepEqual(menuPresses, []);
  key(doc, "keyup"); // released
  key(doc, "keydown"); // a new, deliberate press reaches the menu
  assert.deepEqual(menuPresses, ["menu"]);
});

test("holdUntilKeyup ignores a missing document", () => {
  holdUntilKeyup(null);
  holdUntilKeyup({});
});
