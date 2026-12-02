import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Stream, KeyVault } from "@/lib/models";
import { getAuthUserFromRequest } from "@/lib/auth";
import { signManifestUrl } from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function GET(req, { params }) {
  try {
    await connectDB();
    const auth = await getAuthUserFromRequest(req);
    if (!auth) {
      return NextResponse.json(
        { error: "JWT session required to obtain Signed HLS Manifest URL." },
        { status: 401 }
      );
    }

    const { id } = params;
    const stream = await Stream.findById(id).lean();
    if (!stream) {
      return NextResponse.json({ error: "Stream not found." }, { status: 404 });
    }
    if (stream.status !== "active") {
      return NextResponse.json(
        { error: "Stream is currently offline or terminated.", status: stream.status },
        { status: 404 }
      );
    }

    const mediaBase =
      process.env.NEXT_PUBLIC_MEDIA_SERVER_URL || "http://localhost:4000";
    const { exp, sig, ttl } = signManifestUrl(String(stream._id), 60);
    const signedManifestUrl = `${mediaBase}/live/${stream._id}/index.m3u8?exp=${exp}&sig=${sig}`;

    const activeKey = await KeyVault.findOne({
      streamId: stream._id,
      revoked: false,
    })
      .sort({ rotationIndex: -1 })
      .lean();

    return NextResponse.json({
      signedManifestUrl,
      exp,
      sig,
      ttlSeconds: ttl,
      keyEndpoint: `${mediaBase}/api/v1/key/${stream._id}`,
      viewerJwt: auth.token,
      keyMeta: activeKey
        ? {
            keyId: activeKey.keyId,
            ivHex: activeKey.ivHex,
            rotationIndex: activeKey.rotationIndex,
          }
        : null,
      stream: {
        ...stream,
        _id: String(stream._id),
        creatorId: String(stream.creatorId),
      },
    });
  } catch (err) {
    console.error("[PLAYBACK URL ERROR]", err);
    return NextResponse.json({ error: "Failed to sign playback URL." }, { status: 500 });
  }
}
