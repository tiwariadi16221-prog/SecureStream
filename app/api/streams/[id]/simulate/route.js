import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Stream, AuditTrail } from "@/lib/models";
import { getAuthUserFromRequest } from "@/lib/auth";
import { generateStreamKey, hashStreamKey } from "@/lib/crypto";
import { callMediaInternal } from "@/lib/agentTools";

export async function POST(req, { params }) {
  try {
    await connectDB();
    const auth = await getAuthUserFromRequest(req);
    if (!auth) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!["broadcaster", "admin"].includes(auth.role)) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const { id } = params;
    const body = await req.json();
    const action = body?.action || "start";
    const profile = body?.profile || "normal";

    const stream = await Stream.findById(id);
    if (!stream) {
      return NextResponse.json({ error: "Stream not found." }, { status: 404 });
    }

    if (action === "stop") {
      await callMediaInternal("/internal/simulate/stop", "POST", {
        streamId: String(stream._id),
      });
      return NextResponse.json({ ok: true, status: "idle" });
    }

    // Generate a fresh valid stream key so the simulated FFmpeg publisher authenticates via real RTMP prePublish!
    const rawKey = generateStreamKey();
    stream.streamKeyHash = hashStreamKey(rawKey);
    stream.streamKeyPreview = `${rawKey.slice(0, 14)}...`;
    stream.streamKeyExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    stream.status = "idle";
    stream.aiModerationStatus = "clear";
    stream.lastViolationScore = 0;
    await stream.save();

    await AuditTrail.create({
      adminId: auth.userId,
      adminEmail: auth.email,
      action: "start_stream",
      targetStreamId: stream._id,
      reason: `Started live FFmpeg->RTMP AES-128 broadcast (${profile} profile)`,
    });

    const resp = await callMediaInternal("/internal/simulate/start", "POST", {
      streamId: String(stream._id),
      streamKey: rawKey,
      profile,
    });

    return NextResponse.json({
      ok: true,
      streamId: String(stream._id),
      rawStreamKey: rawKey,
      profile,
      ...resp,
    });
  } catch (err) {
    console.error("[SIMULATE ROUTE ERROR]", err);
    return NextResponse.json(
      { error: err.message || "Failed to control live simulator." },
      { status: 500 }
    );
  }
}
