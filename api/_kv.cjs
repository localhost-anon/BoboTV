// Upstash Redis REST helpers (CommonJS; shared by the api/* functions).
// Reads a KV setting. KV_ENV_PREFIX (optional) names the prefix that a KV
// integration put in front of its variables, for example "myapp_".
function kvEnv(name) { return process.env[(process.env.KV_ENV_PREFIX || "") + name]; }
function base() { return kvEnv("KV_REST_API_URL"); }
function auth() { return { Authorization: "Bearer " + kvEnv("KV_REST_API_TOKEN") }; }

async function kvGetRaw(key) {
  const r = await fetch(base() + "/get/" + encodeURIComponent(key), { headers: auth() });
  if (!r.ok) throw new Error("kv get " + r.status);
  const j = await r.json();
  return j.result; // string or null
}

// Earlier name of a "bobotv:" key when LEGACY_KEY_PREFIX is set, else "".
function legacyKey(key) {
  const prefix = process.env.LEGACY_KEY_PREFIX;
  if (!prefix || key.indexOf("bobotv:") !== 0) return "";
  return prefix.replace(/:$/, "") + ":" + key.slice("bobotv:".length);
}

// Reads a key. When it is missing and a legacy prefix is configured, reads the
// earlier key and copies it forward once, so data carries over after a rename.
async function kvGet(key) {
  const value = await kvGetRaw(key);
  const old = legacyKey(key);
  if ((value !== null && value !== undefined) || !old) return value;
  const prev = await kvGetRaw(old);
  if (prev !== null && prev !== undefined) {
    try { await kvSet(key, prev); } catch (e) { /* serve the old value anyway */ }
  }
  return prev;
}
async function kvSet(key, val) {
  const r = await fetch(base() + "/set/" + encodeURIComponent(key), { method: "POST", headers: auth(), body: val });
  if (!r.ok) throw new Error("kv set " + r.status);
  return r.json();
}
async function kvSAdd(set, member) {
  const r = await fetch(base() + "/sadd/" + encodeURIComponent(set) + "/" + encodeURIComponent(member), { method: "POST", headers: auth() });
  if (!r.ok) throw new Error("kv sadd " + r.status);
  return r.json();
}
async function kvSMembers(set) {
  const r = await fetch(base() + "/smembers/" + encodeURIComponent(set), { headers: auth() });
  if (!r.ok) throw new Error("kv smembers " + r.status);
  const j = await r.json();
  return Array.isArray(j.result) ? j.result : [];
}
async function kvIncr(key) {
  const r = await fetch(base() + "/incr/" + encodeURIComponent(key), { method: "POST", headers: auth() });
  if (!r.ok) throw new Error("kv incr " + r.status);
  const j = await r.json();
  return Number(j.result);
}
async function kvExpire(key, seconds) {
  const r = await fetch(base() + "/expire/" + encodeURIComponent(key) + "/" + Number(seconds), { method: "POST", headers: auth() });
  if (!r.ok) throw new Error("kv expire " + r.status);
  return r.json();
}
// Runs one Redis command, for example ["SET", "k", "v", "EX", "60", "NX"].
async function kvCmd(args) {
  const r = await fetch(base(), {
    method: "POST",
    headers: Object.assign({ "Content-Type": "application/json" }, auth()),
    body: JSON.stringify(args.map(String))
  });
  if (!r.ok) throw new Error("kv " + String(args[0]).toLowerCase() + " " + r.status);
  const j = await r.json();
  return j.result;
}

// The store interface that api/_family.cjs uses. Tests pass an in-memory
// store with the same methods.
const store = {
  get: function (key) { return kvGetRaw(key); },
  set: function (key, value) { return kvCmd(["SET", key, value]); },
  setEx: function (key, value, seconds) { return kvCmd(["SET", key, value, "EX", seconds]); },
  setNX: async function (key, value, seconds) {
    return (await kvCmd(["SET", key, value, "EX", seconds, "NX"])) === "OK";
  },
  del: function (key) { return kvCmd(["DEL", key]); },
  sadd: function (set, member) { return kvCmd(["SADD", set, member]); },
  srem: function (set, member) { return kvCmd(["SREM", set, member]); },
  scard: async function (set) { return Number(await kvCmd(["SCARD", set])); },
  smembers: async function (set) {
    const r = await kvCmd(["SMEMBERS", set]);
    return Array.isArray(r) ? r : [];
  },
  incr: async function (key) { return Number(await kvCmd(["INCR", key])); },
  decr: async function (key) { return Number(await kvCmd(["DECR", key])); },
  expire: function (key, seconds) { return kvCmd(["EXPIRE", key, seconds]); },
  persist: function (key) { return kvCmd(["PERSIST", key]); },
  sismember: async function (set, member) { return Number(await kvCmd(["SISMEMBER", set, member])) === 1; },
  hgetall: async function (key) {
    const r = await kvCmd(["HGETALL", key]);
    const out = {};
    if (Array.isArray(r)) for (let i = 0; i + 1 < r.length; i += 2) out[r[i]] = r[i + 1];
    return out;
  },
  // Every key that matches a pattern (SCAN, so Redis never blocks).
  keys: async function (pattern) {
    const out = [];
    let cursor = "0";
    for (let i = 0; i < 200; i++) {
      const r = await kvCmd(["SCAN", cursor, "MATCH", pattern, "COUNT", 1000]);
      cursor = String(r[0]);
      (r[1] || []).forEach(function (k) { out.push(k); });
      if (cursor === "0") break;
    }
    return out;
  },
  // Several commands in one HTTP call. Resolves the results in order.
  pipeline: async function (cmds) {
    if (!cmds.length) return [];
    const r = await fetch(base() + "/pipeline", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, auth()),
      body: JSON.stringify(cmds.map(function (a) { return a.map(String); }))
    });
    if (!r.ok) throw new Error("kv pipeline " + r.status);
    return (await r.json()).map(function (x) { return x && x.result; });
  }
};

module.exports = { legacyKey, kvGet, kvGetRaw, kvSet, kvSAdd, kvSMembers, kvIncr, kvExpire, kvCmd, store };
