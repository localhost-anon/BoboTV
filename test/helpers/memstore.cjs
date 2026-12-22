// In-memory stand-in for api/_kv.cjs `store` (same methods), with expiry
// tracking so tests can check TTLs.
function memStore(initial) {
  const map = new Map(Object.entries(initial || {}));
  const sets = new Map();
  const ttl = new Map();
  const log = [];
  const hashes = new Map();
  function hash(name) { if (!hashes.has(name)) hashes.set(name, {}); return hashes.get(name); }
  function set(name) { if (!sets.has(name)) sets.set(name, new Set()); return sets.get(name); }
  return {
    map, sets, ttl, log, hashes,
    async get(k) { log.push("get " + k); return map.has(k) ? map.get(k) : null; },
    async set(k, v) { log.push("set " + k); map.set(k, String(v)); ttl.delete(k); return "OK"; },
    async setEx(k, v, s) { map.set(k, String(v)); ttl.set(k, Number(s)); return "OK"; },
    async setNX(k, v, s) { if (map.has(k)) return false; map.set(k, String(v)); ttl.set(k, Number(s)); return true; },
    async del(k) { map.delete(k); hashes.delete(k); sets.delete(k); ttl.delete(k); return 1; },
    async sadd(s, m) { set(s).add(String(m)); return 1; },
    async srem(s, m) { set(s).delete(String(m)); return 1; },
    async scard(s) { return set(s).size; },
    async smembers(s) { return Array.from(set(s)); },
    async incr(k) { const n = Number(map.get(k) || 0) + 1; map.set(k, String(n)); return n; },
    async decr(k) { const n = Number(map.get(k) || 0) - 1; map.set(k, String(n)); return n; },
    async expire(k, s) { ttl.set(k, Number(s)); return 1; },
    async persist(k) { ttl.delete(k); return 1; },
    async sismember(s, m) { return set(s).has(String(m)); },
    async hgetall(k) { return Object.assign({}, hashes.get(k) || {}); },
    async keys(pattern) {
      const re = new RegExp("^" + pattern.split("*").map(function (x) { return x.replace(/[.+?^${}()|[\]\\]/g, "\\$&"); }).join(".*") + "$");
      return Array.from(new Set(Array.from(map.keys()).concat(Array.from(hashes.keys())).concat(Array.from(sets.keys())))).filter(function (k) { return re.test(k); });
    },
    async pipeline(cmds) {
      const out = [];
      for (const a of cmds) {
        const op = String(a[0]).toUpperCase();
        const k = String(a[1]);
        if (op === "HINCRBY") { const h = hash(k); h[a[2]] = String(Number(h[a[2]] || 0) + Number(a[3])); out.push(Number(h[a[2]])); }
        else if (op === "HSET") { const h = hash(k); for (let i = 2; i + 1 < a.length; i += 2) h[a[i]] = String(a[i + 1]); out.push(1); }
        else if (op === "HSETNX") { const h = hash(k); if (h[a[2]] === undefined) { h[a[2]] = String(a[3]); out.push(1); } else out.push(0); }
        else if (op === "SADD") { set(k).add(String(a[2])); out.push(1); }
        else if (op === "EXPIRE") { ttl.set(k, Number(a[2])); out.push(1); }
        else if (op === "PERSIST") { ttl.delete(k); out.push(1); }
        else if (op === "INCR") { out.push(await this.incr(k)); }
        else if (op === "DEL") { map.delete(k); hashes.delete(k); sets.delete(k); ttl.delete(k); out.push(1); }
        else throw new Error("memstore pipeline: " + op);
      }
      log.push("pipeline " + cmds.length);
      return out;
    }
  };
}
module.exports = { memStore };
