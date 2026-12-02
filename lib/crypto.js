const crypto = require("crypto");

const SIGNED_URL_SECRET =
  process.env.SIGNED_URL_SECRET || "securestream_hmac_signed_url_secret_2026";
const MASTER_VAULT_KEY =
  process.env.MASTER_VAULT_KEY || "securestream_aes_vault_master_32byte_key!";

function getVaultMasterKey() {
  return crypto.createHash("sha256").update(MASTER_VAULT_KEY).digest();
}

function hashStreamKey(rawKey) {
  return crypto.createHash("sha256").update(String(rawKey)).digest("hex");
}

function generateStreamKey() {
  return `ss_live_${crypto.randomBytes(12).toString("hex")}`;
}

function generateAes128KeyAndIv() {
  const keyBuffer = crypto.randomBytes(16); // 128-bit cryptographic entropy
  const ivBuffer = crypto.randomBytes(16);
  return {
    keyBuffer,
    keyHex: keyBuffer.toString("hex"),
    ivHex: ivBuffer.toString("hex"),
  };
}

function encryptKeyForVault(rawKeyBuffer) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getVaultMasterKey(), iv);
  const encrypted = Buffer.concat([cipher.update(rawKeyBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

function decryptKeyFromVault(ciphertext) {
  const [ivHex, tagHex, encHex] = String(ciphertext).split(":");
  if (!ivHex || !tagHex || !encHex) {
    throw new Error("Invalid encrypted key vault payload");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getVaultMasterKey(),
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(encHex, "hex")),
    decipher.final(),
  ]);
}

function signManifestUrl(streamId, ttlSeconds = 60) {
  const clampedTtl = Math.min(Math.max(Number(ttlSeconds) || 60, 5), 60);
  const exp = Math.floor(Date.now() / 1000) + clampedTtl;
  const payload = `${streamId}:${exp}`;
  const sig = crypto
    .createHmac("sha256", SIGNED_URL_SECRET)
    .update(payload)
    .digest("hex");
  return { exp, sig, ttl: clampedTtl };
}

function verifySignedManifestUrl(streamId, expStr, sig) {
  if (!expStr || !sig) {
    return { valid: false, statusCode: 403, reason: "Missing Signed URL signature or expiry." };
  }
  const exp = Number(expStr);
  if (!Number.isFinite(exp)) {
    return { valid: false, statusCode: 403, reason: "Malformed Signed URL expiry timestamp." };
  }

  const expectedSig = crypto
    .createHmac("sha256", SIGNED_URL_SECRET)
    .update(`${streamId}:${exp}`)
    .digest("hex");

  const sigBuf = Buffer.from(String(sig));
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, statusCode: 403, reason: "Invalid HMAC Signed URL signature." };
  }

  const now = Math.floor(Date.now() / 1000);
  if (now > exp) {
    return {
      valid: false,
      statusCode: 410,
      reason: "Signed URL expired (TTL exceeded; replay rejected).",
    };
  }

  return { valid: true, statusCode: 200, reason: "Valid Signed URL" };
}

module.exports = {
  hashStreamKey,
  generateStreamKey,
  generateAes128KeyAndIv,
  encryptKeyForVault,
  decryptKeyFromVault,
  signManifestUrl,
  verifySignedManifestUrl,
};
