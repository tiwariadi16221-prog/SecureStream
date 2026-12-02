const fs = require("fs");
const path = require("path");
const { KeyVault } = require("../lib/models");
const {
  generateAes128KeyAndIv,
  encryptKeyForVault,
  decryptKeyFromVault,
} = require("../lib/crypto");

const RUNTIME_DIR = path.resolve(__dirname, "..", "stream_runtime");
const KEYS_DIR = path.join(RUNTIME_DIR, "keys");
const HLS_DIR = path.join(RUNTIME_DIR, "hls");
const SNAPSHOTS_DIR = path.join(RUNTIME_DIR, "snapshots");

for (const dir of [RUNTIME_DIR, KEYS_DIR, HLS_DIR, SNAPSHOTS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

class KeyManager {
  constructor() {
    // Volatile RAM cache of active 16-byte binary AES keys (NFR-3)
    this.activeKeys = new Map();
  }

  async provisionStreamKey(streamId, publicBaseUrl = "http://localhost:4000") {
    const idStr = String(streamId);

    // Revoke any previous non-revoked keys for this stream
    const latest = await KeyVault.findOne({ streamId }).sort({ rotationIndex: -1 });
    const nextRotation = latest ? latest.rotationIndex + 1 : 1;
    await KeyVault.updateMany({ streamId, revoked: false }, { $set: { revoked: true } });

    const { keyBuffer, ivHex } = generateAes128KeyAndIv();
    const keyId = `k_${nextRotation}_${Date.now().toString(36)}`;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await KeyVault.create({
      streamId,
      keyId,
      aesKeyCiphertext: encryptKeyForVault(keyBuffer),
      ivHex,
      expiresAt,
      rotationIndex: nextRotation,
      revoked: false,
    });

    const streamKeyDir = path.join(KEYS_DIR, idStr);
    fs.mkdirSync(streamKeyDir, { recursive: true });

    const keyBinPath = path.join(streamKeyDir, `${keyId}.key`);
    const keyInfoPath = path.join(streamKeyDir, `stream.keyinfo`);
    fs.writeFileSync(keyBinPath, keyBuffer);

    // FFmpeg keyinfo format (Section 6.2):
    // Line 1: Key URI (client fetches key with JWT Bearer header)
    // Line 2: Local binary key path (use forward slashes for Windows FFmpeg compatibility)
    // Line 3: 128-bit hex IV
    const keyUri = `${publicBaseUrl}/api/v1/key/${idStr}?keyId=${keyId}`;
    const ffmpegKeyFilePath = keyBinPath.replace(/\\/g, "/");
    const keyInfoContent = `${keyUri}\n${ffmpegKeyFilePath}\n${ivHex}\n`;
    fs.writeFileSync(keyInfoPath, keyInfoContent, "utf8");

    const record = {
      streamId: idStr,
      keyId,
      keyBuffer,
      ivHex,
      rotationIndex: nextRotation,
      keyInfoPath,
      keyBinPath,
      expiresAt,
      createdAt: new Date(),
    };
    this.activeKeys.set(idStr, record);
    return record;
  }

  async getBinaryKey(streamId, requestedKeyId) {
    const idStr = String(streamId);
    const cached = this.activeKeys.get(idStr);
    if (cached && (!requestedKeyId || cached.keyId === requestedKeyId)) {
      return cached.keyBuffer;
    }

    // Fallback to KeyVault in MongoDB (e.g., if queried by keyId before rotation completes)
    const query = { streamId, revoked: false };
    if (requestedKeyId) query.keyId = requestedKeyId;
    const vaultEntry = await KeyVault.findOne(query).sort({ rotationIndex: -1 });
    if (!vaultEntry || vaultEntry.expiresAt < new Date()) {
      return null;
    }

    const buf = decryptKeyFromVault(vaultEntry.aesKeyCiphertext);
    return buf;
  }

  async revokeStreamKeys(streamId) {
    const idStr = String(streamId);
    this.activeKeys.delete(idStr);
    await KeyVault.updateMany({ streamId, revoked: false }, { $set: { revoked: true } });

    const streamKeyDir = path.join(KEYS_DIR, idStr);
    if (fs.existsSync(streamKeyDir)) {
      try {
        fs.rmSync(streamKeyDir, { recursive: true, force: true });
      } catch {
        // ignore if FFmpeg holds brief file lock while exiting
      }
    }
  }

  getActiveKeyMetadata(streamId) {
    const cached = this.activeKeys.get(String(streamId));
    if (!cached) return null;
    return {
      keyId: cached.keyId,
      ivHex: cached.ivHex,
      rotationIndex: cached.rotationIndex,
      expiresAt: cached.expiresAt,
    };
  }
}

module.exports = {
  KeyManager,
  RUNTIME_DIR,
  KEYS_DIR,
  HLS_DIR,
  SNAPSHOTS_DIR,
};
