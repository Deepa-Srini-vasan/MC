import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { verifyCheckoutSignature } from "@/lib/payments/payments";
import { markPaid } from "@/lib/orders/orders";
import { recordCheckoutPayment } from "@/lib/payments/razorpaySync";
import { gatewayChargePaise } from "@/lib/orders/codRisk";

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = b;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) return NextResponse.json({ error: "Missing payment details" }, { status: 400 });
  if (!verifyCheckoutSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    return NextResponse.json({ error: "Payment could not be verified" }, { status: 400 });
  }
  const order = await db.order.findFirst({ where: { gatewayOrderId: razorpay_order_id } });
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  await markPaid(order.id, razorpay_payment_id);
  // Keep a payment record (with Razorpay's fee, when it can be fetched) for reconciliation. Never throws.
  await recordCheckoutPayment(order.id, razorpay_payment_id, gatewayChargePaise(order));
  return NextResponse.json({ ok: true, number: order.number });
}
