import { NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/auth";
import { ensureSeeded } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function GET(req) {
  await ensureSeeded();
  const auth = await getAuthUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ user: null }, { status: 200 });
  }
  return NextResponse.json({
    user: {
      id: auth.userId,
      username: auth.username,
      email: auth.email,
      role: auth.role,
    },
    token: auth.token,
  });
}
