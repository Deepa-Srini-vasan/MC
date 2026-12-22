import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";

/** Returns the saved cart for a recovery link token. The token only reveals cart contents. */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!/^[a-f0-9]{32}$/.test(token)) return NextResponse.json({ lines: [] }, { status: 404 });
  const snap = await db.cartSnapshot.findUnique({ where: { token } });
  return NextResponse.json({ lines: snap ? JSON.parse(snap.lines) : [] });
}
