import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Stream, KeyVault, ModerationLog, AuditTrail } from "@/lib/models";
import { getAuthUserFromRequest } from "@/lib/auth";
import { callMediaInternal } from "@/lib/agentTools";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    await connectDB();
    const auth = await getAuthUserFromRequest(req);
    if (!auth) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (auth.role !== "admin") {
      return NextResponse.json(
        { error: "RBAC Denied: Admin privileges required." },
        { status: 403 }
      );
    }

    const [streams, moderationLogs, auditTrails, keyVault] = await Promise.all([
      Stream.find().sort({ status: 1, createdAt: -1 }).lean(),
      ModerationLog.find().sort({ timestamp: -1 }).limit(40).lean(),
      AuditTrail.find().sort({ timestamp: -1 }).limit(40).lean(),
      KeyVault.find().sort({ createdAt: -1 }).limit(30).lean(),
    ]);

    let mediaStats = null;
    try {
      mediaStats = await callMediaInternal("/internal/stats", "GET");
    } catch {
      mediaStats = { offline: true, activeCount: 0, autoTerminate: false };
    }

    return NextResponse.json({
      streams: streams.map((s) => ({
        ...s,
        _id: String(s._id),
        creatorId: String(s.creatorId),
      })),
      moderationLogs: moderationLogs.map((l) => ({
        ...l,
        _id: String(l._id),
        streamId: String(l.streamId),
      })),
      auditTrails: auditTrails.map((a) => ({
        ...a,
        _id: String(a._id),
        targetStreamId: a.targetStreamId ? String(a.targetStreamId) : null,
      })),
      keyVault: keyVault.map((k) => ({
        _id: String(k._id),
        streamId: String(k.streamId),
        keyId: k.keyId,
        ivHex: k.ivHex,
        rotationIndex: k.rotationIndex,
        revoked: k.revoked,
        expiresAt: k.expiresAt,
        createdAt: k.createdAt,
        aesKeyCiphertextPreview: `${String(k.aesKeyCiphertext).slice(0, 22)}...`,
      })),
      mediaStats,
    });
  } catch (err) {
    console.error("[ADMIN OVERVIEW ERROR]", err);
    return NextResponse.json({ error: "Failed to fetch admin overview." }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await getAuthUserFromRequest(req);
    if (!auth || auth.role !== "admin") {
      return NextResponse.json({ error: "Admin privileges required." }, { status: 403 });
    }
    const body = await req.json();
    const res = await callMediaInternal("/internal/settings", "POST", {
      autoTerminate: Boolean(body?.autoTerminate),
    });
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
