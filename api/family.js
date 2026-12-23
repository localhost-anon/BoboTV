// /api/family — families of devices.
//
//   POST ?action=create   {deviceId, deviceKey, name}        start a new family
//   POST ?action=join     {code, deviceId, deviceKey, name}  join with a 6-digit code
//   GET                                       (signed)       the family's settings + devices
//   POST ?action=save     {added, hidden, blockedVideos, limits}  (signed)
//   POST ?action=code                         (signed)       new join code, 10 minutes
//   POST ?action=remove   {deviceId}          (signed)       remove a device
//   POST ?action=rename   {deviceId, name}    (signed)
//   GET  ?action=device                       (signed)       this device's favorites, progress, minutes
//   POST ?action=device   {saved, progress, usage, updatedAt}  (signed)
//   POST ?action=migrate | summary | raw      admin only (x-bobotv-admin)
//
// Bodies are JSON sent as text/plain, so the server signs the exact bytes.
// Only create and join carry the device key; every other call is signed.
const kv = require("./_kv.cjs");
const rl = require("./_ratelimit.cjs");
const fam = require("./_family.cjs");
const c = require("./_crypto.cjs");
const ops = require("./_ops.cjs");

function parse(req) {
  const b = req.body;
  if (b === undefined || b === null || b === "") return {};
  if (typeof b === "object") return b;
  try { return JSON.parse(b); } catch (e) { throw new fam.HttpError(400, "bad_json"); }
}

function isAdmin(req) {
  const expected = process.env.BOBOTV_ADMIN_TOKEN || "";
  const given = (req.headers && req.headers["x-bobotv-admin"]) || "";
  return expected.length >= 32 && c.sameHex(c.sha256hex(given), c.sha256hex(expected));
}

// Hashed client IP for the per-IP create and join limits (never stored raw).
function ipHashOf(req) { return rl.hashIp(rl.clientIp(req)); }

function createHandler(deps) {
  deps = deps || {};
  const store = deps.store || kv.store;
  const now = deps.now || function () { return Date.now(); };

  return ops.withOps("family", async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    try {
      const q = req.query || {};
      const action = String(q.action || "");
      const method = req.method;
      const t = now();

      if (method === "POST" && (action === "create" || action === "join")) {
        const body = parse(req);
        const ipHash = ipHashOf(req);
        const claimed = String((body && body.deviceId) || "");
        if (fam.DEVICE_ID.test(claimed)) {
          Object.assign(req.boboOps, { claimed: claimed, kind: claimed.slice(0, claimed.indexOf("-")), enrolled: action, ipHash: ipHash });
        }
        const reply = action === "create"
          ? await fam.createFamily(store, body, t, ipHash)
          : await fam.joinFamily(store, body, t, ipHash);
        req.boboOps.familyId = reply.familyId;
        res.status(200).json(reply);
        return;
      }

      if (method === "POST" && (action === "migrate" || action === "summary" || action === "raw")) {
        if (!isAdmin(req)) throw new fam.HttpError(401, "unauthorized");
        if (action === "migrate") { res.status(200).json(await fam.migrateHousehold(store, t)); return; }
        const id = String(parse(req).familyId || await store.get("bobotv:migrated") || "");
        if (!fam.FAMILY_ID.test(id)) throw new fam.HttpError(404, "no_family");
        if (action === "summary") { res.status(200).json(await fam.familySummary(store, id)); return; }
        res.status(200).json({ familyId: id, raw: await store.get("bobotv:family:" + id) });
        return;
      }

      const auth = await fam.authenticate(store, req, t);
      const family = await fam.familyFor(store, auth);

      if (method === "GET" && !action) { res.status(200).json(fam.publicState(family, auth.deviceId)); return; }
      if (method === "POST" && action === "save") { res.status(200).json(await fam.saveState(store, family, parse(req), auth, { kidCheck: deps.kidCheck })); return; }
      if (method === "POST" && action === "code") { res.status(200).json(await fam.issueCode(store, family.id, fam.PAIR_TTL_S)); return; }
      if (method === "POST" && action === "remove") { res.status(200).json(await fam.removeDevice(store, family, String(parse(req).deviceId || ""))); return; }
      if (method === "POST" && action === "rename") {
        const b = parse(req);
        res.status(200).json(await fam.renameDevice(store, family, String(b.deviceId || ""), b.name));
        return;
      }
      if (method === "GET" && action === "device") { res.status(200).json(await fam.readDeviceData(store, family, auth)); return; }
      if (method === "POST" && action === "device") { res.status(200).json(await fam.writeDeviceData(store, family, auth, parse(req))); return; }
      res.status(405).json({ error: "method not allowed" });
    } catch (e) {
      if (e instanceof fam.HttpError) {
        res.status(e.status).json(Object.assign({ error: e.code }, e.extra || {}));
        return;
      }
      res.status(500).json({ error: "server_error" });
    }
  }, { store: store, now: now });
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
