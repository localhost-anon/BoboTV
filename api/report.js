// POST /api/report                 (signed) one app error: {type, screen, platform, version}
//                                  Error type only: no video IDs, titles or watch data.
//                                  At most 20 per device per day.
// POST /api/report?action=diag    (signed) a sent report ("Send report" / "Send feedback"):
//                                  failure reason, video, versions, optional note.
//                                  Fixed fields only; 30 days; 5 per device per day.
// POST /api/report?action=review   a blocked device asks for a review: {deviceId, message}
//                                  Signed when the device is enrolled. A device that was
//                                  never enrolled (blocked by IP) sends its ID in the body;
//                                  the request must come from a blocked IP.
const kv = require("./_kv.cjs");
const rl = require("./_ratelimit.cjs");
const fam = require("./_family.cjs");
const ops = require("./_ops.cjs");

const REVIEWS_PER_IP_PER_DAY = 3;

function parse(req) {
  const b = req.body;
  if (b === undefined || b === null || b === "") return {};
  if (typeof b === "object") return b;
  try { return JSON.parse(b); } catch (e) { throw new fam.HttpError(400, "bad_json"); }
}

function createHandler(deps) {
  deps = deps || {};
  const store = deps.store || kv.store;
  const now = deps.now || function () { return Date.now(); };
  return ops.withOps("report", async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") { res.status(405).json({ error: "method not allowed" }); return; }
    try {
      const t = now();
      const action = String((req.query && req.query.action) || "");
      if (action === "review") {
        const body = parse(req);
        const ipHash = rl.hashIp(rl.clientIp(req));
        let deviceId = "";
        if (req.headers && req.headers["x-bobo-device"]) {
          const auth = await fam.authenticate(store, req, t, { allowBlocked: true });
          if (!auth.blocked) throw new fam.HttpError(409, "not_blocked");
          deviceId = auth.deviceId;
        } else {
          deviceId = String(body.deviceId || "");
          if (!fam.DEVICE_ID.test(deviceId)) throw new fam.HttpError(400, "bad_device");
          if (!(await ops.isBlocked(store, deviceId, t)) && !(await ops.ipBlocked(store, ipHash))) {
            throw new fam.HttpError(409, "not_blocked");
          }
          if (await store.get("bobotv:device:" + deviceId)) throw new fam.HttpError(401, "unsigned");
        }
        const dayKey = "bobotv:rl:review:ip:" + ipHash + ":" + new Date(t).toISOString().slice(0, 10);
        const n = await store.incr(dayKey);
        if (n === 1) await store.expire(dayKey, 2 * 86400);
        if (n > REVIEWS_PER_IP_PER_DAY) throw new fam.HttpError(429, "too_many_requests");
        res.status(200).json(await ops.fileAppeal(store, deviceId, body.message, t));
        return;
      }
      if (action === "diag") {
        const auth = await fam.authenticate(store, req, t);
        const out = await ops.saveDiag(store, auth.deviceId, parse(req), t);
        res.status(out.status).json(out.body);
        return;
      }
      const auth = await fam.authenticate(store, req, t);
      const out = await ops.appError(store, auth.deviceId, parse(req), t);
      res.status(out.status).json(out.body);
    } catch (e) {
      if (e instanceof fam.HttpError) { res.status(e.status).json(Object.assign({ error: e.code }, e.extra || {})); return; }
      res.status(500).json({ error: "server_error" });
    }
  }, { store: store, now: now });
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
