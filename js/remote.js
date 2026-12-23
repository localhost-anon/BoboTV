// Client for the family backend (/api/family). `request` is a signed fetch
// (js/identity.js createSigner): request(path, {method, body}). Every call
// degrades gracefully (resolves null/false) and never throws, so the app keeps
// working from its local copy when offline.
const FAMILY = "/api/family";

function json(res) { return res.json().catch(function () { return null; }); }

function stateOf(j) {
  const state = {
    added: j.added || [],
    hidden: j.hidden || [],
    blockedVideos: j.blockedVideos || [],
    limits: j.limits || null
  };
  if (Array.isArray(j.keywords)) state.keywords = j.keywords;
  return state;
}

// The family's shared settings. `onFamily` (optional) receives the whole reply,
// which also lists the family's devices.
export function loadRemote(request, onFamily) {
  return Promise.resolve().then(function () { return request(FAMILY); }).then(function (res) {
    if (!res || !res.ok) return null;
    return json(res);
  }).then(function (j) {
    if (!j || typeof j !== "object") return null;
    if (typeof onFamily === "function") { try { onFamily(j); } catch (e) { /* display only */ } }
    return stateOf(j);
  }).catch(function () { return null; });
}

export var SAVE_RETRY_MS = 800;
export function saveRemote(state, request) {
  const body = {
    added: (state && state.added) || [],
    hidden: (state && state.hidden) || [],
    blockedVideos: (state && state.blockedVideos) || [],
    limits: (state && state.limits) || null
  };
  // Send keywords only when this device has a list; else the server keeps its own.
  if (state && Array.isArray(state.keywords)) body.keywords = state.keywords;
  function once() { return request(FAMILY + "?action=save", { method: "POST", body: body }); }
  return Promise.resolve().then(once).then(function (res) {
    // 409 can mean another save from this family is still running: try once more.
    if (res && res.status === 409) {
      return new Promise(function (r) { setTimeout(r, SAVE_RETRY_MS); }).then(once);
    }
    return res;
  }).then(function (res) { return !!(res && res.ok); }).catch(function () { return false; });
}

// Fire-and-forget after adding a channel. The server reuses a fresh shared
// cache, so this costs a YouTube call only when no family has it yet.
export function requestCrawl(channelId, request) {
  return Promise.resolve().then(function () {
    return request("/api/crawl?channel=" + encodeURIComponent(channelId), { method: "POST" });
  }).then(function (res) { return !!(res && res.ok); }).catch(function () { return false; });
}

// Create and join send the device key once (plain fetch, no signature yet).
// Resolve {ok, status, body}; never throw.
function enroll(action, body, fetchFn) {
  const f = fetchFn || function (u, o) { return fetch(u, o); };
  return Promise.resolve().then(function () {
    return f(FAMILY + "?action=" + action, {
      method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body), cache: "no-store"
    });
  }).then(function (res) {
    return json(res).then(function (b) { return { ok: !!res.ok, status: res.status, body: b }; });
  }).catch(function () { return { ok: false, status: 0, body: null }; });
}
export function createFamily(body, fetchFn) { return enroll("create", body, fetchFn); }
export function joinFamily(body, fetchFn) { return enroll("join", body, fetchFn); }

// Reads the family state with its status, so the caller can tell "not in a
// family" (401 unknown_device) from "offline" (status 0).
export function checkFamily(request) {
  return Promise.resolve().then(function () { return request(FAMILY); }).then(function (res) {
    return json(res).then(function (b) { return { ok: !!res.ok, status: res.status, body: b }; });
  }).catch(function () { return { ok: false, status: 0, body: null }; });
}

function post(request, action, body) {
  return Promise.resolve().then(function () {
    return request(FAMILY + "?action=" + action, { method: "POST", body: body });
  }).then(function (res) {
    return json(res).then(function (b) { return { ok: !!res.ok, status: res.status, body: b }; });
  }).catch(function () { return { ok: false, status: 0, body: null }; });
}
export function newJoinCode(request) { return post(request, "code"); }
export function removeDevice(deviceId, request) { return post(request, "remove", { deviceId: deviceId }); }

export function loadDeviceData(request) {
  return Promise.resolve().then(function () { return request(FAMILY + "?action=device"); }).then(function (res) {
    return res && res.ok ? json(res) : null;
  }).catch(function () { return null; });
}

export function saveDeviceData(data, request, keepalive) {
  return Promise.resolve().then(function () {
    return request(FAMILY + "?action=device", { method: "POST", body: data, keepalive: !!keepalive });
  }).then(function (res) { return !!(res && res.ok); }).catch(function () { return false; });
}
