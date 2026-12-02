const { connectDB } = require("./db");
const { Stream, ModerationLog, KeyVault, AuditTrail } = require("./models");
const { generateAes128KeyAndIv, encryptKeyForVault } = require("./crypto");

const MEDIA_INTERNAL_URL =
  process.env.MEDIA_SERVER_INTERNAL_URL || "http://127.0.0.1:4000";
const INTERNAL_SECRET =
  process.env.MEDIA_INTERNAL_SECRET || "securestream_internal_control_2026";

async function callMediaInternal(path, method = "GET", body = null) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${MEDIA_INTERNAL_URL}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": INTERNAL_SECRET,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Media server returned ${res.status}`);
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

const TOOL_DECLARATIONS = [
  {
    name: "get_active_streams",
    description:
      "Retrieves all broadcasts (active and recent) with creator identity, viewer count, ingress bitrate, FPS, and current AI moderation status flags.",
    parameters: {
      type: "object",
      properties: {
        onlyActive: {
          type: "boolean",
          description: "If true, filter only currently active broadcasts.",
        },
      },
    },
  },
  {
    name: "check_stream_health",
    description:
      "Inspects specific stream telemetry: FPS stability, dropped frames, network jitter, active AES key rotation status, and latest AI moderation logs.",
    parameters: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "The MongoDB ObjectId string (or partial title match) of the stream.",
        },
      },
      required: ["id"],
    },
  },
  {
    name: "terminate_stream",
    description:
      "Immediately terminates the RTMP ingestion process, drops HLS manifest, and revokes active decryption keys for a stream.",
    parameters: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "The stream ID to terminate.",
        },
        reason: {
          type: "string",
          description: "Administrative reason for terminating the broadcast.",
        },
      },
      required: ["id", "reason"],
    },
  },
  {
    name: "revoke_key",
    description:
      "Rotates and revokes cryptographic AES-128 key pair for a stream, instantly freezing unauthorized client playback.",
    parameters: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "The stream ID whose cryptographic AES-128 key should be revoked and rotated.",
        },
        reason: {
          type: "string",
          description: "Reason for key revocation/rotation.",
        },
      },
      required: ["id"],
    },
  },
];

async function resolveStreamByIdOrTitle(idOrQuery) {
  await connectDB();
  if (!idOrQuery) return null;
  const trimmed = String(idOrQuery).trim();
  if (/^[a-fA-F0-9]{24}$/.test(trimmed)) {
    const exact = await Stream.findById(trimmed);
    if (exact) return exact;
  }
  const all = await Stream.find().sort({ status: 1, updatedAt: -1 });
  return (
    all.find((s) => String(s._id).endsWith(trimmed)) ||
    all.find((s) => s.title.toLowerCase().includes(trimmed.toLowerCase())) ||
    null
  );
}

async function terminateInDatabaseFallback(streamId, reason, adminUser) {
  await KeyVault.updateMany({ streamId, revoked: false }, { $set: { revoked: true } });
  const updated = await Stream.findByIdAndUpdate(
    streamId,
    {
      $set: {
        status: reason.toLowerCase().includes("ban") || reason.toLowerCase().includes("ai") ? "banned" : "idle",
        ingressBitrate: 0,
        fps: 0,
        endedAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );
  await AuditTrail.create({
    adminId: adminUser?.userId || null,
    adminEmail: adminUser?.email || "system@securestream.io",
    action: "terminate",
    targetStreamId: streamId,
    reason,
  });
  return updated;
}

async function rotateKeyInDatabaseFallback(streamId, reason, adminUser) {
  const latest = await KeyVault.findOne({ streamId }).sort({ rotationIndex: -1 });
  const nextRotation = latest ? latest.rotationIndex + 1 : 1;
  await KeyVault.updateMany({ streamId, revoked: false }, { $set: { revoked: true } });

  const { keyBuffer, ivHex } = generateAes128KeyAndIv();
  const keyId = `k_${nextRotation}_${Date.now().toString(36)}`;
  await KeyVault.create({
    streamId,
    keyId,
    aesKeyCiphertext: encryptKeyForVault(keyBuffer),
    ivHex,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    rotationIndex: nextRotation,
    revoked: false,
  });
  await AuditTrail.create({
    adminId: adminUser?.userId || null,
    adminEmail: adminUser?.email || "system@securestream.io",
    action: "revoke_key",
    targetStreamId: streamId,
    reason,
  });
  return { keyId, rotationIndex: nextRotation, ivHex };
}

async function executeAdminTool(name, args = {}, adminUser = null) {
  await connectDB();

  if (name === "get_active_streams") {
    const filter = args?.onlyActive ? { status: "active" } : {};
    const streams = await Stream.find(filter).sort({ status: 1, createdAt: -1 });
    return {
      total: streams.length,
      activeCount: streams.filter((s) => s.status === "active").length,
      flaggedCount: streams.filter((s) => s.aiModerationStatus === "flagged").length,
      streams: streams.map((s) => ({
        id: String(s._id),
        title: s.title,
        creatorName: s.creatorName,
        status: s.status,
        ingressBitrate: s.ingressBitrate,
        fps: s.fps,
        networkJitterMs: s.networkJitterMs,
        viewerCount: s.viewerCount,
        aiModerationStatus: s.aiModerationStatus,
        lastViolationScore: s.lastViolationScore,
        startedAt: s.startedAt,
      })),
    };
  }

  if (name === "check_stream_health") {
    const stream = await resolveStreamByIdOrTitle(args?.id);
    if (!stream) {
      return { error: `Stream "${args?.id}" not found.` };
    }
    const logs = await ModerationLog.find({ streamId: stream._id })
      .sort({ timestamp: -1 })
      .limit(5);
    const activeKey = await KeyVault.findOne({ streamId: stream._id, revoked: false }).sort({
      rotationIndex: -1,
    });
    return {
      id: String(stream._id),
      title: stream.title,
      status: stream.status,
      telemetry: {
        ingressBitrateKbps: stream.ingressBitrate,
        fps: stream.fps,
        droppedFrames: stream.droppedFrames,
        networkJitterMs: stream.networkJitterMs,
        aiModerationStatus: stream.aiModerationStatus,
        lastViolationScore: stream.lastViolationScore,
      },
      activeKey: activeKey
        ? {
            keyId: activeKey.keyId,
            rotationIndex: activeKey.rotationIndex,
            ivHex: activeKey.ivHex,
            expiresAt: activeKey.expiresAt,
          }
        : null,
      recentModerationLogs: logs.map((l) => ({
        violationType: l.violationType,
        confidenceScore: l.confidenceScore,
        details: l.details,
        timestamp: l.timestamp,
      })),
    };
  }

  if (name === "terminate_stream") {
    const stream = await resolveStreamByIdOrTitle(args?.id);
    if (!stream) {
      return { error: `Stream "${args?.id}" not found.` };
    }
    const reason = args?.reason || "Terminated by Admin AI Assistant";
    try {
      const resp = await callMediaInternal(`/internal/streams/${stream._id}/terminate`, "POST", {
        reason,
        admin: adminUser,
      });
      return {
        terminated: true,
        streamId: String(stream._id),
        title: stream.title,
        reason,
        status: resp?.stream?.status || "idle",
      };
    } catch {
      const updated = await terminateInDatabaseFallback(stream._id, reason, adminUser);
      return {
        terminated: true,
        streamId: String(stream._id),
        title: stream.title,
        reason,
        status: updated?.status || "idle",
        note: "Applied in MongoDB (external Media Server offline).",
      };
    }
  }

  if (name === "revoke_key") {
    const stream = await resolveStreamByIdOrTitle(args?.id);
    if (!stream) {
      return { error: `Stream "${args?.id}" not found.` };
    }
    const reason = args?.reason || "Key rotation triggered by Admin AI Assistant";
    try {
      const resp = await callMediaInternal(`/internal/streams/${stream._id}/revoke-key`, "POST", {
        reason,
        admin: adminUser,
      });
      return {
        revokedAndRotated: true,
        streamId: String(stream._id),
        title: stream.title,
        newKeyId: resp.keyId,
        rotationIndex: resp.rotationIndex,
        ivHex: resp.ivHex,
      };
    } catch {
      const resp = await rotateKeyInDatabaseFallback(stream._id, reason, adminUser);
      return {
        revokedAndRotated: true,
        streamId: String(stream._id),
        title: stream.title,
        newKeyId: resp.keyId,
        rotationIndex: resp.rotationIndex,
        ivHex: resp.ivHex,
        note: "Rotated in MongoDB KeyVault (external Media Server offline).",
      };
    }
  }

  return { error: `Unknown tool: ${name}` };
}

module.exports = {
  TOOL_DECLARATIONS,
  executeAdminTool,
  callMediaInternal,
  terminateInDatabaseFallback,
  rotateKeyInDatabaseFallback,
};
