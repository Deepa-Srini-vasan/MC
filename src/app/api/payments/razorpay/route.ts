import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { ownOrderWhere } from "@/lib/orders/guestOrders"; // own order, or one this browser placed as a guest
import { createRazorpayOrder, razorpayEnabled } from "@/lib/payments/payments";
import { gatewayChargePaise } from "@/lib/orders/codRisk";
import { autopayLive, createMandateOrder, ensureCustomer, UPI_AUTOPAY_MAX_PAISE } from "@/lib/payments/razorpayRecurring";

/** Creates (or reuses) the Razorpay order for one of our orders. */
export async function POST(req: Request) {
  if (!razorpayEnabled()) return NextResponse.json({ error: "Razorpay is not configured" }, { status: 404 });
  const { number } = await req.json().catch(() => ({}));
  const where = await ownOrderWhere(String(number));
  const order = where ? await db.order.findFirst({ where, include: { user: true } }) : null;
  if (!order || order.status !== "PENDING_PAYMENT") return NextResponse.json({ error: "This order can't be paid" }, { status: 400 });
  // Partial COD orders are charged the advance only.
  const amount = gatewayChargePaise(order);
  let gatewayOrderId = order.gatewayOrderId;
  // First box of a subscription with UPI AutoPay on: the payment also sets up the mandate for renewals.
  const sub = order.subscriptionId && autopayLive() ? await db.subscription.findUnique({ where: { id: order.subscriptionId } }) : null;
  const mandate = sub && sub.payMode === "AUTOPAY" && sub.mandateStatus !== "ACTIVE" && amount <= UPI_AUTOPAY_MAX_PAISE;
  let customerId = sub?.rzpCustomerId ?? null;
  if (!gatewayOrderId) {
    if (mandate) {
      customerId ??= (await ensureCustomer({ name: order.shipName, phone: order.shipPhone, email: order.user.email })).id;
      await db.subscription.update({ where: { id: sub.id }, data: { rzpCustomerId: customerId } });
      gatewayOrderId = (await createMandateOrder(amount, order.number, customerId)).id;
    } else {
      gatewayOrderId = (await createRazorpayOrder(amount, order.number)).id;
    }
    await db.order.update({ where: { id: order.id }, data: { gatewayOrderId } });
  }
  return NextResponse.json({
    key: process.env.RAZORPAY_KEY_ID,
    amount,
    gatewayOrderId,
    name: order.shipName,
    contact: order.shipPhone,
    email: order.user.email ?? undefined,
    ...(mandate && customerId ? { recurring: true, customerId } : {}),
  });
}
