const mongoose = require("mongoose");

const UserSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["broadcaster", "viewer", "admin"],
      default: "viewer",
    },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: "ss_users" }
);

const StreamSchema = new mongoose.Schema(
  {
    creatorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    creatorName: { type: String, default: "Broadcaster" },
    streamKeyHash: { type: String, required: true, index: true },
    streamKeyPreview: { type: String, default: "" },
    streamKeyExpiresAt: { type: Date, required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    category: { type: String, default: "Live Broadcast" },
    status: {
      type: String,
      enum: ["active", "idle", "banned"],
      default: "idle",
      index: true,
    },
    ingressBitrate: { type: Number, default: 0 },
    fps: { type: Number, default: 0 },
    droppedFrames: { type: Number, default: 0 },
    networkJitterMs: { type: Number, default: 0 },
    viewerCount: { type: Number, default: 0 },
    isSimulated: { type: Boolean, default: false },
    simulationProfile: { type: String, default: "normal" },
    aiModerationStatus: {
      type: String,
      enum: ["clear", "warning", "flagged", "terminated"],
      default: "clear",
    },
    lastViolationScore: { type: Number, default: 0 },
    lastFrameUri: { type: String, default: "" },
    startedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: "ss_streams" }
);

const KeyVaultSchema = new mongoose.Schema(
  {
    streamId: { type: mongoose.Schema.Types.ObjectId, ref: "Stream", required: true },
    keyId: { type: String, required: true },
    aesKeyCiphertext: { type: String, required: true },
    ivHex: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    rotationIndex: { type: Number, default: 1 },
    revoked: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: "ss_keyvault" }
);
KeyVaultSchema.index({ streamId: 1, keyId: 1 }, { unique: true });

const ModerationLogSchema = new mongoose.Schema(
  {
    streamId: { type: mongoose.Schema.Types.ObjectId, ref: "Stream", required: true, index: true },
    streamTitle: { type: String, default: "" },
    timestamp: { type: Date, default: Date.now, index: true },
    violationType: {
      type: String,
      enum: ["nudity", "violence", "degradation", "clear"],
      required: true,
    },
    confidenceScore: { type: Number, required: true, min: 0, max: 1 },
    snapshotUri: { type: String, default: "" },
    details: { type: String, default: "" },
    autoTerminated: { type: Boolean, default: false },
  },
  { collection: "ss_moderationlogs" }
);

const AuditTrailSchema = new mongoose.Schema(
  {
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    adminEmail: { type: String, default: "system@securestream.io" },
    action: {
      type: String,
      enum: [
        "terminate",
        "revoke_key",
        "ban_stream",
        "generate_key",
        "start_stream",
        "ai_auto_terminate",
        "security_block",
      ],
      required: true,
    },
    targetStreamId: { type: mongoose.Schema.Types.ObjectId, ref: "Stream", default: null },
    reason: { type: String, default: "" },
    ipAddress: { type: String, default: "127.0.0.1" },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { collection: "ss_audittrails" }
);

const User = mongoose.models.User || mongoose.model("User", UserSchema);
const Stream = mongoose.models.Stream || mongoose.model("Stream", StreamSchema);
const KeyVault = mongoose.models.KeyVault || mongoose.model("KeyVault", KeyVaultSchema);
const ModerationLog =
  mongoose.models.ModerationLog || mongoose.model("ModerationLog", ModerationLogSchema);
const AuditTrail =
  mongoose.models.AuditTrail || mongoose.model("AuditTrail", AuditTrailSchema);

module.exports = {
  User,
  Stream,
  KeyVault,
  ModerationLog,
  AuditTrail,
};
