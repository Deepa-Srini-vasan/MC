import { NextResponse } from "next/server";
import { readSession } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { saveCart } from "@/lib/orders/cartRecovery";

/** Logged-in customers' carts are mirrored here so they work across devices. */
export async function GET() {
  const s = await readSession();
  if (!s) return NextResponse.json({ lines: [] });
  const snap = await db.cartSnapshot.findUnique({ where: { userId: s.uid } });
  return NextResponse.json({ lines: snap ? JSON.parse(snap.lines) : [] });
}

export async function POST(req: Request) {
  const s = await readSession();
  // Guests' carts live only in their browser, so there is nothing to save. Not an error: the storefront calls this on every cart change.
  if (!s || s.role !== "CUSTOMER") return NextResponse.json({ ok: true, saved: false });
  const body = await req.json().catch(() => ({}));
  await saveCart(s.uid, Array.isArray(body.lines) ? body.lines : []);
  return NextResponse.json({ ok: true, saved: true });
}
