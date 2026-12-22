import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SRC = readFileSync(new URL("../js/launch.js", import.meta.url), "utf8");
const SEED_A = "a".repeat(64);
const SEED_B = "b".repeat(64);
const TIZEN_UA = "Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36";
const WEBVIEW_UA = "Mozilla/5.0 (Linux; Android 17; SM-S938B Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0 Mobile Safari/537.36";
const CHROME_UA = "Mozilla/5.0 (Linux; Android 17; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36";
const SAFARI_UA = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function launch(hash, ua, stored) {
  const items = new Map(Object.entries(stored || {}));
  const win = {
    location: { hash, pathname: "/index.html", search: "" },
    navigator: { userAgent: ua },
    localStorage: { getItem: (k) => (items.has(k) ? items.get(k) : null), setItem: (k, v) => items.set(k, String(v)) },
    history: { replaceState() {} }
  };
  vm.runInNewContext(SRC, { window: win });
  return { seed: items.get("bobotv.seed") || null, kind: items.get("bobotv.kind") || null };
}

test("the TV and Android launchers set the seed on a fresh install and again on later launches", () => {
  assert.deepEqual(launch("#s=" + SEED_A + "&k=tv", TIZEN_UA), { seed: SEED_A, kind: "tv" });
  assert.deepEqual(launch("#s=" + SEED_A + "&k=and", WEBVIEW_UA), { seed: SEED_A, kind: "and" });
  assert.deepEqual(launch("#s=" + SEED_A + "&k=and", WEBVIEW_UA, { "bobotv.seed": SEED_A, "bobotv.kind": "and" }), { seed: SEED_A, kind: "and" });
});

test("a link seed never replaces a seed the device already has", () => {
  const stored = { "bobotv.seed": SEED_A, "bobotv.kind": "tv" };
  assert.deepEqual(launch("#s=" + SEED_B + "&k=tv", TIZEN_UA, stored), { seed: SEED_A, kind: "tv" });
  assert.deepEqual(launch("#s=" + SEED_B + "&k=and", WEBVIEW_UA, { "bobotv.seed": SEED_A, "bobotv.kind": "and" }), { seed: SEED_A, kind: "and" });
});

test("a plain browser ignores a link seed, even with no seed stored", () => {
  for (const ua of [CHROME_UA, SAFARI_UA]) {
    assert.deepEqual(launch("#s=" + SEED_B + "&k=and", ua), { seed: null, kind: null });
    assert.deepEqual(launch("#s=" + SEED_B + "&k=tv", ua), { seed: null, kind: null });
  }
  // A kind that does not match the engine is ignored too.
  assert.deepEqual(launch("#s=" + SEED_B + "&k=tv", WEBVIEW_UA), { seed: null, kind: null });
  assert.deepEqual(launch("#s=" + SEED_B, TIZEN_UA), { seed: null, kind: null });
});
