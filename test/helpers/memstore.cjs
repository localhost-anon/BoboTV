// In-memory stand-in for api/_kv.cjs `store` (same methods), with expiry
// tracking so tests can check TTLs.
function memStore(initial) {
  const map = new Map(Object.entries(initial || {}));
  const sets = new Map();
  const ttl = new Map();
  const log = [];
  function set(name) { if (!sets.has(name)) sets.set(name, new Set()); return sets.get(name); }
  return {
    map, sets, ttl, log,
    async get(k) { log.push("get " + k); return map.has(k) ? map.get(k) : null; },
    async set(k, v) { log.push("set " + k); map.set(k, String(v)); ttl.delete(k); return "OK"; },
    async setEx(k, v, s) { map.set(k, String(v)); ttl.set(k, Number(s)); return "OK"; },
    async setNX(k, v, s) { if (map.has(k)) return false; map.set(k, String(v)); ttl.set(k, Number(s)); return true; },
    async del(k) { map.delete(k); ttl.delete(k); return 1; },
    async sadd(s, m) { set(s).add(String(m)); return 1; },
    async srem(s, m) { set(s).delete(String(m)); return 1; },
    async scard(s) { return set(s).size; },
    async smembers(s) { return Array.from(set(s)); },
    async incr(k) { const n = Number(map.get(k) || 0) + 1; map.set(k, String(n)); return n; },
    async decr(k) { const n = Number(map.get(k) || 0) - 1; map.set(k, String(n)); return n; },
    async expire(k, s) { ttl.set(k, Number(s)); return 1; },
    async persist(k) { ttl.delete(k); return 1; }
  };
}
module.exports = { memStore };
