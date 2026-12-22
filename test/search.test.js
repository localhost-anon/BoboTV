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
