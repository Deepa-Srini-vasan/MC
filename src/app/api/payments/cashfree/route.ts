import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { ownOrderWhere } from "@/lib/orders/guestOrders"; // own order, or one this browser placed as a guest
import { cashfreeEnabled } from "@/lib/payments/payments";
import { createCashfreeSession } from "@/lib/payments/cashfree";

/** Starts a Cashfree payment for one of the signed-in customer's unpaid orders. */
export async function POST(req: Request) {
  if (!cashfreeEnabled()) return NextResponse.json({ error: "Cashfree is not configured" }, { status: 404 });
  const { number } = await req.json().catch(() => ({}));
  const where = await ownOrderWhere(String(number));
  const order = where ? await db.order.findFirst({ where, include: { user: { select: { email: true } } } }) : null;
  if (!order || order.status !== "PENDING_PAYMENT") return NextResponse.json({ error: "This order can't be paid" }, { status: 400 });
  try {
    const { user, ...o } = order;
    const session = await createCashfreeSession(o, user.email);
    return NextResponse.json({ sessionId: session.sessionId, mode: session.mode }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "The payment page couldn't be opened" }, { status: 502 });
  }
}
