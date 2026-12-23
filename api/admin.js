// POST /api/admin?action=…   admin only (header x-bobotv-admin = BOBOTV_ADMIN_TOKEN)
//   stats {days}      adoption: families, devices, active devices, new and joined per day
//   errors {days}     failed API answers per route and status, app errors per type
//   devices           every device seen in the last 30 days
//   device {deviceId} one device: activity, block, review request
//   flagged {days}    devices and IPs over an abuse threshold (hints, not blocks)
//   diags {limit}     sent reports, newest first (30 days)
//   reviews           open review requests from blocked devices
//   block {deviceId, reason}   refuse the device; its last IP cannot create or join for 7 days
//   unblock {deviceId}
const kv = require("./_kv.cjs");
const fam = require("./_family.cjs");
const ops = require("./_ops.cjs");
const c = require("./_crypto.cjs");

function isAdmin(req) {
  const expected = process.env.BOBOTV_ADMIN_TOKEN || "";
  const given = (req.headers && req.headers["x-bobotv-admin"]) || "";
  return expected.length >= 32 && c.sameHex(c.sha256hex(given), c.sha256hex(expected));
}

function parse(req) {
  const b = req.body;
  if (b === undefined || b === null || b === "") return {};
  if (typeof b === "object") return b;
  try { return JSON.parse(b); } catch (e) { throw new fam.HttpError(400, "bad_json"); }
}

function deviceIdOf(body) {
  const id = String(body.deviceId || "");
  if (!fam.DEVICE_ID.test(id)) throw new fam.HttpError(400, "bad_device");
  return id;
}

function createHandler(deps) {
  deps = deps || {};
  const store = deps.store || kv.store;
  const now = deps.now || function () { return Date.now(); };
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    try {
      if (req.method !== "POST") throw new fam.HttpError(405, "method_not_allowed");
      if (!isAdmin(req)) throw new fam.HttpError(401, "unauthorized");
      const t = now();
      const action = String((req.query && req.query.action) || "");
      const body = parse(req);
      let out;
      if (action === "stats") out = await ops.stats(store, t, body.days);
      else if (action === "errors") out = await ops.errors(store, t, body.days);
      else if (action === "devices") out = { devices: await ops.devices(store, t) };
      else if (action === "device") out = await ops.deviceInfo(store, deviceIdOf(body), t);
      else if (action === "flagged") out = { flagged: await ops.flagged(store, t, body.days), thresholds: ops.FLAG_AT };
      else if (action === "diags") out = { reports: await ops.listDiags(store, body.limit) };
      else if (action === "reviews") out = { reviews: await ops.listAppeals(store) };
      else if (action === "block") out = await ops.block(store, deviceIdOf(body), body.reason, t);
      else if (action === "unblock") out = await ops.unblock(store, deviceIdOf(body));
      else throw new fam.HttpError(404, "unknown_action");
      res.status(200).json(out);
    } catch (e) {
      if (e instanceof fam.HttpError) { res.status(e.status).json({ error: e.code }); return; }
      res.status(500).json({ error: "server_error" });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
