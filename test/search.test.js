import { test } from "node:test";
import assert from "node:assert/strict";
import { searchChannels, searchErrorMessage, SEARCH_RATE_LIMITED_MESSAGE } from "../js/search.js";

test("searchChannels GETs /api/search?q= and returns channels", async () => {
  let url = "";
  const fetchFn = async (u) => { url = u; return { ok: true, json: async () => ({ channels: [
    { id: "UC1", name: "Bluey", thumbnail: "u" }
  ] }) }; };
  const out = await searchChannels("bluey", { fetchFn });
  assert.match(url, /\/api\/search\?q=bluey$/);
  assert.deepEqual(out, [{ id: "UC1", name: "Bluey", thumbnail: "u" }]);
});

test("searchChannels returns [] on non-ok/thrown", async () => {
  assert.deepEqual(await searchChannels("x", { fetchFn: async () => ({ ok: false }) }), []);
  assert.deepEqual(await searchChannels("x", { fetchFn: async () => { throw new Error("net"); } }), []);
});

test("searchChannels rejects with code rate_limited on a 429 (other errors still resolve to [])", async () => {
  await assert.rejects(
    searchChannels("x", { fetchFn: async () => ({ ok: false, status: 429, json: async () => ({ error: "rate_limited" }) }) }),
    (err) => err.code === "rate_limited"
  );
  assert.deepEqual(await searchChannels("x", { fetchFn: async () => ({ ok: false, status: 500 }) }), []);
});

test("searchErrorMessage maps a rate-limit error to the parent-facing message", () => {
  assert.equal(searchErrorMessage({ code: "rate_limited" }), SEARCH_RATE_LIMITED_MESSAGE);
  assert.equal(searchErrorMessage({ code: "rate_limited" }), "Too many searches right now. Try again in a few minutes.");
  assert.equal(searchErrorMessage(new Error("net")), "Couldn't search right now.");
  assert.equal(searchErrorMessage(undefined), "Couldn't search right now.");
});

test("searchChannels reports how many results the kid check hid, and a 503 rejects with kid_check", async () => {
  const { searchChannels, hiddenMessage, checkChannelKid } = await import("../js/search.js");
  let hidden = -1;
  const out = await searchChannels("x", { onHidden: (n) => { hidden = n; }, fetchFn: async () => ({ ok: true, status: 200, json: async () => ({ channels: [{ id: "UC1" }], hidden: 2 }) }) });
  assert.deepEqual(out, [{ id: "UC1" }]);
  assert.equal(hidden, 2);
  assert.equal(hiddenMessage(2), "2 channels hidden: not made for kids.");
  assert.equal(hiddenMessage(1), "1 channel hidden: not made for kids.");
  assert.equal(hiddenMessage(0), "");
  await assert.rejects(searchChannels("x", { fetchFn: async () => ({ ok: false, status: 503 }) }), (e) => e.code === "kid_check");
  const v = await checkChannelKid("UC1", { fetchFn: async (u) => { assert.ok(u.includes("channel=UC1")); return { ok: true, status: 200, json: async () => ({ ok: false, share: 0.4 }) }; } });
  assert.deepEqual(v, { ok: false, share: 0.4 });
  await assert.rejects(checkChannelKid("UC1", { fetchFn: async () => ({ ok: false, status: 503 }) }), (e) => e.code === "kid_check");
});
