import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Stream, AuditTrail } from "@/lib/models";
import { getAuthUserFromRequest } from "@/lib/auth";
import { generateStreamKey, hashStreamKey } from "@/lib/crypto";

export const dynamic = "force-dynamic";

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
    const stream = await Stream.findById(id);
    if (!stream) {
      return NextResponse.json({ error: "Stream not found." }, { status: 404 });
    }
    if (auth.role !== "admin" && String(stream.creatorId) !== String(auth.userId)) {
      return NextResponse.json({ error: "Not stream owner." }, { status: 403 });
    }

    const rawStreamKey = generateStreamKey();
    stream.streamKeyHash = hashStreamKey(rawStreamKey);
    stream.streamKeyPreview = `${rawStreamKey.slice(0, 14)}...`;
    stream.streamKeyExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    if (stream.status === "banned") {
      stream.status = "idle";
    }
    await stream.save();

    await AuditTrail.create({
      adminId: auth.userId,
      adminEmail: auth.email,
      action: "generate_key",
      targetStreamId: stream._id,
      reason: "Rotated RTMP ingestion stream key.",
    });

    return NextResponse.json({
      rawStreamKey,
      streamKeyPreview: stream.streamKeyPreview,
      rtmpUrl: process.env.NEXT_PUBLIC_RTMP_URL || "rtmp://localhost:1935/live",
      expiresAt: stream.streamKeyExpiresAt,
    });
  } catch (err) {
    console.error("[ROTATE STREAM KEY ERROR]", err);
    return NextResponse.json({ error: "Failed to rotate stream key." }, { status: 500 });
  }
}
