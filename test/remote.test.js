import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { loadRemote, saveRemote, requestCrawl, joinFamily, checkFamily } from "../js/remote.js";
import { deriveIdentity, createSigner, enrollmentBody, readSeed, defaultDeviceName, resetClockOffset } from "../js/identity.js";

const require = createRequire(import.meta.url);
process.env.BOBOTV_MASTER_KEY = process.env.BOBOTV_MASTER_KEY || crypto.randomBytes(32).toString("base64");
const { memStore } = require("./helpers/memstore.cjs");
const familyApi = require("../api/family.js");
const state = require("../api/_state.cjs");

const SEED = "ab".repeat(32);

test("loadRemote reads the family state through the signed request", async () => {
  let url = "";
  let family = null;
  const request = async (u) => { url = u; return { ok: true, json: async () => ({ added: [{ id: "UC1", name: "A" }], hidden: ["UCx"], devices: [{ id: "d" }] }) }; };
  const out = await loadRemote(request, (j) => { family = j; });
  assert.equal(url, "/api/family");
  assert.deepEqual(out, { added: [{ id: "UC1", name: "A" }], hidden: ["UCx"], blockedVideos: [], limits: null });
  assert.equal(family.devices.length, 1);
});

test("loadRemote and saveRemote never throw", async () => {
  assert.equal(await loadRemote(async () => ({ ok: false })), null);
  assert.equal(await loadRemote(async () => { throw new Error("net"); }), null);
  assert.equal(await saveRemote({}, async () => { throw new Error("net"); }), false);
  assert.equal(await saveRemote({}, async () => ({ ok: false })), false);
  assert.equal(await requestCrawl("UC1", async () => { throw new Error("net"); }), false);
});

test("saveRemote posts the state object, which the server sanitizer accepts", async () => {
  let opts = null;
  let url = "";
  const ok = await saveRemote({
    added: [], hidden: [],
    blockedVideos: [{ id: "v1", title: "one", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T00:00:00Z" }]
  }, async (u, o) => { url = u; opts = o; return { ok: true }; });
  assert.equal(ok, true);
  assert.equal(url, "/api/family?action=save");
  assert.equal(opts.method, "POST");
  assert.deepEqual(state.cleanState(opts.body).blockedVideos, [
    { id: "v1", title: "one", thumbnail: "", channelId: "UC1", channelName: "A", blockedAt: "2026-06-21T00:00:00Z" }
  ]);
});

test("requestCrawl posts to /api/crawl?channel=", async () => {
  let url = "";
  assert.equal(await requestCrawl("UC1", async (u, o) => { url = u + " " + o.method; return { ok: true }; }), true);
  assert.equal(url, "/api/crawl?channel=UC1 POST");
});

test("the same seed always gives the same device ID and key", async () => {
  const a = await deriveIdentity(SEED, "tv");
  const b = await deriveIdentity(SEED, "tv");
  assert.deepEqual(a, b);
  assert.match(a.deviceId, /^tv-[0-9a-f]{40}$/);
  assert.match(a.deviceKey, /^[0-9a-f]{64}$/);
  assert.equal(a.deviceId.indexOf(SEED.slice(0, 20)), -1, "the ID does not reveal the seed");
  const other = await deriveIdentity("cd".repeat(32), "tv");
  assert.notEqual(other.deviceId, a.deviceId);
});

test("readSeed keeps a launcher seed and makes one random seed for a browser", () => {
  const mem = new Map();
  const win = { localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v) }, crypto: globalThis.crypto };
  const first = readSeed(win);
  assert.equal(first.kind, "web");
  assert.match(first.seed, /^[0-9a-f]{64}$/);
  assert.deepEqual(readSeed(win), first, "a browser keeps its seed");
  mem.set("bobotv.seed", SEED);
  mem.set("bobotv.kind", "tv");
  assert.deepEqual(readSeed(win), { seed: SEED, kind: "tv" });
});

test("defaultDeviceName names the device kind", () => {
  assert.equal(defaultDeviceName("tv", ""), "Samsung TV");
  assert.equal(defaultDeviceName("atv", "Mozilla/5.0 (Linux; Android 14; wv)"), "Android TV");
  assert.equal(defaultDeviceName("web", "Mozilla/5.0 (Linux; Android 15; SM-S938B) Mobile"), "Android phone");
  assert.equal(defaultDeviceName("web", "Mozilla/5.0 (Macintosh)"), "Mac");
});

// End to end: the browser signer against the real server handler.
function bridge(handler) {
  return async function (url, init) {
    const res = {
      code: 0, payload: null, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.code = c; return this; },
      json(b) { this.payload = b; return this; }
    };
    const q = Object.fromEntries(new URL(url, "https://x").searchParams);
    await handler({ method: init.method, url, query: q, headers: Object.assign({}, init.headers), body: init.body || "" }, res);
    const text = JSON.stringify(res.payload);
    const out = { ok: res.code >= 200 && res.code < 300, status: res.code, json: async () => JSON.parse(text) };
    out.clone = () => out;
    return out;
  };
}

test("a device joins with a code, then its signed requests pass the server check", async () => {
  const store = memStore();
  let now = Date.parse("2026-12-22T12:00:00Z");
  const handler = familyApi.createHandler({ store, now: () => now, kidCheck: async (ids) => Object.fromEntries(ids.map((id) => [id, { ok: true }])) });
  const fetchFn = bridge(handler);
  const tv = await deriveIdentity(SEED, "tv");
  const created = await fetchFn("/api/family?action=create", { method: "POST", body: JSON.stringify(enrollmentBody(tv, { name: "TV" })) });
  assert.equal(created.status, 200);
  const tvFetch = createSigner(tv, { fetch: fetchFn, now: () => now });
  assert.equal(await saveRemote({ added: [{ id: "UC" + "1".repeat(22), name: "One" }], hidden: [] }, tvFetch), true);
  const code = await (await tvFetch("/api/family?action=code", { method: "POST" })).json();
  const phone = await deriveIdentity("cd".repeat(32), "and");
  const joined = await joinFamily(enrollmentBody(phone, { code: code.code, name: "Phone" }), fetchFn);
  assert.equal(joined.ok, true);
  const phoneFetch = createSigner(phone, { fetch: fetchFn, now: () => now });
  const st = await loadRemote(phoneFetch);
  assert.equal(st.added[0].name, "One");
  // A device whose clock is 10 minutes slow is corrected once and passes.
  resetClockOffset();
  const slowFetch = createSigner(phone, { fetch: fetchFn, now: () => now - 10 * 60 * 1000 });
  assert.equal((await checkFamily(slowFetch)).ok, true);
  resetClockOffset();
  // A device that never joined gets "unknown_device".
  const stranger = createSigner(await deriveIdentity("ef".repeat(32), "web"), { fetch: fetchFn, now: () => now });
  const r = await checkFamily(stranger);
  assert.equal(r.status, 401);
  assert.equal(r.body.error, "unknown_device");
});

test("saveRemote tries once more after a 409 (another save still running)", async () => {
  let calls = 0;
  const ok = await saveRemote({ added: [], hidden: [] }, async () => { calls++; return calls === 1 ? { ok: false, status: 409 } : { ok: true, status: 200 }; });
  assert.equal(ok, true);
  assert.equal(calls, 2);
  calls = 0;
  assert.equal(await saveRemote({}, async () => { calls++; return { ok: false, status: 409 }; }), false);
  assert.equal(calls, 2);
});
