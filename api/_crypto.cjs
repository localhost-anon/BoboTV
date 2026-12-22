// Encryption and request-signature helpers (CommonJS, Node crypto).
//
// Envelope encryption: each family has its own random 32-byte data key. The
// family's data is stored as AES-256-GCM ciphertext under that key, and the
// key itself is stored encrypted under the master key (BOBOTV_MASTER_KEY,
// 32 bytes in base64). A Redis reader sees only ciphertext.
//
// Request signing: a device signs every request with its device key:
//   HMAC-SHA256(key, METHOD \n path \n time \n sha256hex(body))
// The key travels once, when the device joins a family.
const crypto = require("crypto");

const SIGNATURE_WINDOW_MS = 5 * 60 * 1000;

function masterKey() {
  const raw = process.env.BOBOTV_MASTER_KEY || "";
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("BOBOTV_MASTER_KEY must be 32 bytes in base64");
  return key;
}

function randomKey() { return crypto.randomBytes(32); }

// Returns base64(iv | tag | ciphertext).
function encrypt(key, text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(String(text), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

// Throws when the ciphertext was changed or the key is wrong.
function decrypt(key, packed) {
  const buf = Buffer.from(String(packed), "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}

function wrapKey(key) { return encrypt(masterKey(), key.toString("base64")); }
function unwrapKey(wrapped) { return Buffer.from(decrypt(masterKey(), wrapped), "base64"); }

function sha256hex(text) {
  return crypto.createHash("sha256").update(String(text || ""), "utf8").digest("hex");
}

function signatureBase(method, path, time, body) {
  return String(method).toUpperCase() + "\n" + path + "\n" + time + "\n" + sha256hex(body);
}

function sign(keyHex, method, path, time, body) {
  return crypto.createHmac("sha256", Buffer.from(keyHex, "hex"))
    .update(signatureBase(method, path, time, body)).digest("hex");
}

// Constant-time comparison of two hex strings.
function sameHex(a, b) {
  const x = Buffer.from(String(a || ""), "hex");
  const y = Buffer.from(String(b || ""), "hex");
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

function freshTime(time, now) {
  const t = Number(time);
  return Number.isFinite(t) && Math.abs(now - t) <= SIGNATURE_WINDOW_MS;
}

function randomId(bytes) { return crypto.randomBytes(bytes || 16).toString("hex"); }

// A 6-digit join code with no leading zero.
function joinCode() { return String(crypto.randomInt(100000, 1000000)); }

module.exports = {
  SIGNATURE_WINDOW_MS, masterKey, randomKey, encrypt, decrypt, wrapKey, unwrapKey,
  sha256hex, sign, sameHex, freshTime, randomId, joinCode
};
