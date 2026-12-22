// Retired. Household settings now belong to a family of devices and live
// behind signed requests at /api/family. The old shared endpoint answers 410,
// so an old copy of the app cannot read or overwrite any family's data.
const { cleanState } = require("./_state.cjs");

async function handler(req, res) {
  res.status(410).json({ error: "gone", use: "/api/family" });
}

handler.cleanState = cleanState;

module.exports = handler;
module.exports.cleanState = cleanState;
