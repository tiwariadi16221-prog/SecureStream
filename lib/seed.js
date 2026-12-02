const bcrypt = require("bcryptjs");
const { connectDB } = require("./db");
const { User, Stream, ModerationLog, AuditTrail } = require("./models");
const { hashStreamKey, generateStreamKey } = require("./crypto");

let seedPromise = null;

async function ensureSeeded() {
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    await connectDB();

    const demoAccounts = [
      {
        username: "Dr. Reena / Admin",
        email: "admin@securestream.io",
        passwordPlain: "Admin@123",
        role: "admin",
      },
      {
        username: "Adarsh Broadcaster",
        email: "broadcaster@securestream.io",
        passwordPlain: "Stream@123",
        role: "broadcaster",
      },
      {
        username: "Authorized Viewer",
        email: "viewer@securestream.io",
        passwordPlain: "Viewer@123",
        role: "viewer",
      },
    ];

    for (const acc of demoAccounts) {
      const existing = await User.findOne({ email: acc.email });
      if (!existing) {
        const passwordHash = await bcrypt.hash(acc.passwordPlain, 10);
        await User.create({
          username: acc.username,
          email: acc.email,
          passwordHash,
          role: acc.role,
        });
      }
    }

    const streamCount = await Stream.countDocuments();
    if (streamCount === 0) {
      const broadcaster = await User.findOne({ email: "broadcaster@securestream.io" });
      const admin = await User.findOne({ email: "admin@securestream.io" });

      if (broadcaster) {
        const rawKey1 = generateStreamKey();
        const rawKey2 = generateStreamKey();
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

        const s1 = await Stream.create({
          creatorId: broadcaster._id,
          creatorName: broadcaster.username,
          streamKeyHash: hashStreamKey(rawKey1),
          streamKeyPreview: `${rawKey1.slice(0, 14)}...`,
          streamKeyExpiresAt: expiresAt,
          title: "USICT Keynote: Cryptographic HLS & AI Telemetry",
          description: "Primary encrypted broadcast feed demonstrating AES-128-CBC HLS segmentation.",
          category: "Academic Keynote",
          status: "idle",
          ingressBitrate: 0,
          fps: 0,
          viewerCount: 0,
          aiModerationStatus: "clear",
        });

        await Stream.create({
          creatorId: broadcaster._id,
          creatorName: broadcaster.username,
          streamKeyHash: hashStreamKey(rawKey2),
          streamKeyPreview: `${rawKey2.slice(0, 14)}...`,
          streamKeyExpiresAt: expiresAt,
          title: "Security Lab: Real-Time Moderation Stress Channel",
          description: "Secondary test channel for multi-stream admin grid and OpenCV sampling.",
          category: "Security Lab",
          status: "idle",
          ingressBitrate: 0,
          fps: 0,
          viewerCount: 0,
          aiModerationStatus: "clear",
        });

        await ModerationLog.create({
          streamId: s1._id,
          streamTitle: s1.title,
          violationType: "clear",
          confidenceScore: 0.04,
          details: "Initial baseline OpenCV keyframe health verification passed.",
          autoTerminated: false,
        });

        if (admin) {
          await AuditTrail.create({
            adminId: admin._id,
            adminEmail: admin.email,
            action: "generate_key",
            targetStreamId: s1._id,
            reason: "Initialized baseline SecureStream broadcast channels.",
          });
        }
      }
    }
  })().catch((err) => {
    seedPromise = null;
    throw err;
  });

  return seedPromise;
}

module.exports = { ensureSeeded };
