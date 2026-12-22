// Prints an /api/admin answer (JSON on stdin) as readable tables.
// Usage: node scripts/ops-print.mjs <action>
const action = process.argv[2] || "";
// Server text can hold device-supplied notes: drop control, format and
// text-direction characters before anything reaches the terminal.
const UNSAFE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
function safe(s) { return String(s).replace(UNSAFE, " "); }
function clean(v) {
  if (typeof v === "string") return safe(v);
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v)) o[safe(k)] = clean(v[k]); return o; }
  return v;
}
let text = "";
process.stdin.on("data", (d) => { text += d; });
process.stdin.on("end", () => {
  let j;
  try { j = JSON.parse(text); } catch (e) { process.stdout.write(safe(text) + "\n"); process.exit(1); }
  j = clean(j);
  if (j && j.error) { console.error("✗ " + j.error); process.exit(1); }
  const k = (o) => `tv ${o.tv}  android ${o.and}  android-tv ${o.atv || 0}  web ${o.web}`;
  const pad = (s, n) => String(s).padEnd(n);
  const shortId = (id) => id.length > 16 ? id.slice(0, 16) + "…" : id;
  if (action === "stats") {
    console.log(`Families: ${j.totals.families}    Devices: ${j.totals.deviceCount} (${k(j.totals.devices)})`);
    console.log(`Active, last 7 days:  ${k(j.activeLast7Days)}`);
    console.log(`Active, last 30 days: ${k(j.activeLast30Days)}\n`);
    console.log(pad("day", 12) + pad("active", 22) + pad("new families", 18) + pad("joined", 16) + pad("requests", 10) + "errors");
    for (const d of j.days) {
      const a = d.active, n = d.newFamilies, jn = d.joinedDevices;
      const sum = (o) => o.tv + o.and + (o.atv || 0) + o.web;
      const f = (o) => `${sum(o)} (${o.tv}/${o.and}/${o.atv || 0}/${o.web})`;
      console.log(pad(d.day, 12) + pad(f(a), 22) + pad(f(n), 18) +
        pad(f(jn), 16) + pad(d.requests, 10) + d.errors);
    }
    console.log("\n(tv/android/android-tv/web)");
  } else if (action === "errors") {
    console.log(`API answers with status 400+, last ${j.days} days (route status: count)`);
    if (!j.api.length) console.log("  none");
    for (const e of j.api) console.log("  " + pad(e.key, 24) + e.count);
    console.log(`\nApp errors (type screen platform version: count)`);
    if (!j.app.length) console.log("  none");
    for (const e of j.app) console.log("  " + pad(e.key, 44) + e.count);
  } else if (action === "devices") {
    console.log(pad("device", 20) + pad("kind", 6) + pad("family", 10) + pad("first seen", 12) + pad("last seen", 18) + pad("req", 7) + pad("err", 6) + pad("app", 5) + "blocked");
    for (const d of j.devices) {
      console.log(pad(shortId(d.deviceId), 20) + pad(d.kind, 6) + pad(d.family || "-", 10) + pad((d.firstSeen || "").slice(0, 10), 12) +
        pad((d.lastSeen || "").slice(0, 16).replace("T", " "), 18) + pad(d.requests, 7) + pad(d.errors, 6) + pad(d.appErrors, 5) + (d.blocked ? "BLOCKED" : ""));
    }
    console.log(`\n${j.devices.length} devices seen in the last 30 days. Use the full ID from \`bobo device <id-prefix>\`.`);
  } else if (action === "flagged") {
    if (!j.flagged.length) console.log("Nothing flagged.");
    for (const f of j.flagged) console.log(pad(f.day, 12) + pad(f.who, 60) + pad(f.reason, 16) + `${f.count} (flag at ${f.threshold})` + (f.blocked ? "  BLOCKED" : ""));
    console.log("\nFlags are hints. Block a device with `bobo block <deviceId> [reason]`. ip: entries are hashed IPs and cannot be blocked directly.");
  } else if (action === "reviews") {
    if (!j.reviews.length) console.log("No open review requests.");
    for (const r of j.reviews) console.log(`${r.at.slice(0, 16).replace("T", " ")}  ${r.kind}  ${r.deviceId}\n    ${r.message || "(no note)"}`);
  } else {
    console.log(JSON.stringify(j, null, 2));
  }
});
