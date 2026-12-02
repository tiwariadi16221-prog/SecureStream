import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Stream, AuditTrail } from "@/lib/models";
import { getAuthUserFromRequest } from "@/lib/auth";
import {
  callMediaInternal,
  terminateInDatabaseFallback,
  rotateKeyInDatabaseFallback,
} from "@/lib/agentTools";

export const dynamic = "force-dynamic";

export async function POST(req, { params }) {
  try {
    await connectDB();
    const auth = await getAuthUserFromRequest(req);
    if (!auth) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    if (auth.role !== "admin") {
      return NextResponse.json(
        { error: "RBAC Violation: Admin role required for stream governance actions." },
        { status: 403 }
      );
    }

    const { id } = params;
    const body = await req.json();
    const action = body?.action;
    const reason = body?.reason || "Manual admin dashboard intervention";
    const adminInfo = { userId: auth.userId, email: auth.email };

    if (action === "terminate") {
      try {
        const resp = await callMediaInternal(`/internal/streams/${id}/terminate`, "POST", {
          reason,
          admin: adminInfo,
        });
        return NextResponse.json(resp);
      } catch {
        const stream = await terminateInDatabaseFallback(id, reason, adminInfo);
        return NextResponse.json({ ok: true, stream, mode: "database-fallback" });
      }
    }

    if (action === "revoke_key") {
      try {
        const resp = await callMediaInternal(`/internal/streams/${id}/revoke-key`, "POST", {
          reason,
          admin: adminInfo,
        });
        return NextResponse.json(resp);
      } catch {
        const resp = await rotateKeyInDatabaseFallback(id, reason, adminInfo);
        return NextResponse.json({ ok: true, ...resp, mode: "database-fallback" });
      }
    }

    if (action === "unban") {
      const stream = await Stream.findByIdAndUpdate(
        id,
        { $set: { status: "idle", aiModerationStatus: "clear", lastViolationScore: 0 } },
        { returnDocument: "after" }
      );
      await AuditTrail.create({
        adminId: auth.userId,
        adminEmail: auth.email,
        action: "generate_key",
        targetStreamId: id,
        reason: "Admin cleared ban status on stream.",
      });
      return NextResponse.json({ ok: true, stream });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (err) {
    console.error("[ADMIN ACTION ERROR]", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
