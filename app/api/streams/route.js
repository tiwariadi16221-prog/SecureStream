import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Stream, KeyVault, AuditTrail } from "@/lib/models";
import { getAuthUserFromRequest } from "@/lib/auth";
import { generateStreamKey, hashStreamKey } from "@/lib/crypto";
import { ensureSeeded } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureSeeded();
    await connectDB();

    const streams = await Stream.find().sort({ status: 1, createdAt: -1 }).lean();
    const activeKeys = await KeyVault.find({ revoked: false }).lean();
    const keyMap = new Map();
    for (const k of activeKeys) {
      keyMap.set(String(k.streamId), {
        keyId: k.keyId,
        ivHex: k.ivHex,
        rotationIndex: k.rotationIndex,
        expiresAt: k.expiresAt,
      });
    }

    const enriched = streams.map((s) => ({
      ...s,
      _id: String(s._id),
      creatorId: String(s.creatorId),
      activeKeyMeta: keyMap.get(String(s._id)) || null,
    }));

    return NextResponse.json({ streams: enriched });
  } catch (err) {
    console.error("[GET /api/streams]", err);
    return NextResponse.json({ error: "Failed to load streams." }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    await connectDB();
    const auth = await getAuthUserFromRequest(req);
    if (!auth) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (!["broadcaster", "admin"].includes(auth.role)) {
      return NextResponse.json(
        { error: "Only broadcasters or admins can provision stream channels." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const title = String(body?.title || "").trim();
    const description = String(body?.description || "").trim();
    const category = String(body?.category || "Encrypted Live").trim();

    if (!title) {
      return NextResponse.json({ error: "Stream title is required." }, { status: 400 });
    }

    const rawStreamKey = generateStreamKey();
    const streamKeyHash = hashStreamKey(rawStreamKey);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const created = await Stream.create({
      creatorId: auth.userId,
      creatorName: auth.username || auth.email,
      streamKeyHash,
      streamKeyPreview: `${rawStreamKey.slice(0, 14)}...`,
      streamKeyExpiresAt: expiresAt,
      title,
      description,
      category,
      status: "idle",
    });

    await AuditTrail.create({
      adminId: auth.userId,
      adminEmail: auth.email,
      action: "generate_key",
      targetStreamId: created._id,
      reason: `Provisioned new time-limited RTMP stream key for "${title}"`,
    });

    return NextResponse.json(
      {
        stream: {
          ...created.toObject(),
          _id: String(created._id),
          creatorId: String(created.creatorId),
        },
        rawStreamKey,
        rtmpUrl: process.env.NEXT_PUBLIC_RTMP_URL || "rtmp://localhost:1935/live",
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[POST /api/streams]", err);
    return NextResponse.json({ error: "Failed to create stream." }, { status: 500 });
  }
}
