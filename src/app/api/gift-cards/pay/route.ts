import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { readSession } from "@/lib/auth/auth";
import { createRazorpayOrder, razorpayEnabled } from "@/lib/payments/payments";
import { giftCardChargePaise } from "@/lib/payments/giftCards";

/** Creates (or reuses) the Razorpay order for an unpaid gift card. Charged at face value (no GST on vouchers). */
export async function POST(req: Request) {
  if (!razorpayEnabled()) return NextResponse.json({ error: "Razorpay is not configured", code: "razorpay_not_configured" }, { status: 404 });
  const s = await readSession();
  const { id } = await req.json().catch(() => ({}));
  const card = s ? await db.giftCard.findFirst({ where: { id: String(id ?? ""), buyerId: s.uid }, include: { buyer: { select: { name: true, phone: true, email: true } } } }) : null;
  if (!card || card.status !== "PENDING_PAYMENT") return NextResponse.json({ error: "This gift card can't be paid", code: "gift_card_cannot_be_paid" }, { status: 400 });
  const amount = giftCardChargePaise(card);
  let gatewayOrderId = card.gatewayOrderId;
  if (!gatewayOrderId) {
    gatewayOrderId = (await createRazorpayOrder(amount, `GC-${card.id.slice(-12)}`)).id;
    await db.giftCard.update({ where: { id: card.id }, data: { gatewayOrderId } });
  }
  return NextResponse.json({
    key: process.env.RAZORPAY_KEY_ID,
    amount,
    gatewayOrderId,
    name: card.buyer?.name ?? undefined,
    contact: card.buyer?.phone,
    email: card.buyer?.email ?? undefined,
  });
}
