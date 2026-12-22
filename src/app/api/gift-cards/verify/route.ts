import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { readSession } from "@/lib/auth/auth";
import { verifyCheckoutSignature } from "@/lib/payments/payments";
import { recordCheckoutPayment } from "@/lib/payments/razorpaySync";
import { activateGiftCard, giftCardChargePaise } from "@/lib/payments/giftCards";

/**
 * Razorpay Checkout returned for a gift card: checks the signature, activates the card and returns
 * the code ONCE to the buyer (when it is delivered now). The webhook does the same if this never arrives.
 */
export async function POST(req: Request) {
  const s = await readSession();
  const b = await req.json().catch(() => ({}));
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = b;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) return NextResponse.json({ error: "Missing payment details", code: "payment_details_missing" }, { status: 400 });
  if (!verifyCheckoutSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    return NextResponse.json({ error: "Payment could not be verified", code: "payment_not_verified" }, { status: 400 });
  }
  const card = await db.giftCard.findFirst({ where: { gatewayOrderId: razorpay_order_id } });
  if (!card) return NextResponse.json({ error: "Gift card not found", code: "gift_card_not_found" }, { status: 404 });
  const { card: active, code } = await activateGiftCard(card.id, razorpay_payment_id, "RAZORPAY");
  // Gateway record for reconciliation (no order; known by GiftCard.paymentRef). Never throws.
  await recordCheckoutPayment(null, razorpay_payment_id, giftCardChargePaise(card));
  // Only the buyer's own browser gets the code.
  const mine = !!s && card.buyerId === s.uid;
  return NextResponse.json(
    { ok: true, status: active?.status, last4: active?.last4, code: mine ? code : null, scheduledFor: active?.sentAt ? null : active?.sendAt },
    { headers: { "Cache-Control": "no-store" } },
  );
}
