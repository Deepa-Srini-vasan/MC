import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { verifyWebhookSignature } from "@/lib/payments/payments";
import { markPaid } from "@/lib/orders/orders";
import { recordRazorpayPayment, recordRazorpayRefund, recordRazorpaySettlement } from "@/lib/payments/razorpaySync";
import { reconcileSettlements } from "@/lib/payments/reconcile";
import { gatewayChargePaise } from "@/lib/orders/codRisk";
import { activateGiftCard, giftCardChargePaise } from "@/lib/payments/giftCards";
import { sendRenewalPayLink } from "@/lib/orders/subscriptions";

/**
 * Razorpay webhook (payment.captured / order.paid). This is the source of truth:
 * it confirms orders even if the customer closes the browser before returning.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature") ?? "")) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  const evt = JSON.parse(raw);
  const payment = evt?.payload?.payment?.entity;
  if ((evt.event === "payment.captured" || evt.event === "order.paid") && payment?.order_id) {
    const order = await db.order.findFirst({ where: { gatewayOrderId: payment.order_id } });
    if (order && payment.amount === gatewayChargePaise(order)) await markPaid(order.id, payment.id);
    // Gift card purchases have their own Razorpay order (no store order, no invoice).
    if (!order) {
      const card = await db.giftCard.findFirst({ where: { gatewayOrderId: payment.order_id } });
      if (card && payment.amount === giftCardChargePaise(card)) await activateGiftCard(card.id, payment.id, "RAZORPAY");
    }
  }
  // UPI AutoPay renewals: a failed debit gets the usual pay link; a cancelled or rejected mandate moves
  // the subscription to pay links.
  try {
    if (evt.event === "payment.failed" && payment?.order_id) {
      const order = await db.order.findFirst({ where: { gatewayOrderId: payment.order_id, subscriptionId: { not: null }, status: "PENDING_PAYMENT" }, include: { subscription: true } });
      if (order?.subscription && payment.token_id && order.subscription.mandateRef === payment.token_id) await sendRenewalPayLink(order, order.subscription.shipPhone);
    }
    const token = evt?.payload?.token?.entity;
    if (["token.cancelled", "token.rejected", "token.paused"].includes(evt.event) && typeof token?.id === "string") {
      await db.subscription.updateMany({ where: { mandateRef: token.id }, data: { mandateStatus: "FAILED" } });
    }
  } catch (e) {
    console.error("razorpay webhook: autopay handling failed", e);
  }
  // Reconciliation records (payments with fees, refunds, payouts). A failure here must not make
  // Razorpay retry the order confirmation above, so it is logged and swallowed.
  // TODO(verify against Razorpay docs): payload shapes for refund.processed and settlement.processed.
  try {
    if ((evt.event === "payment.captured" || evt.event === "order.paid") && payment?.id) await recordRazorpayPayment({ ...payment, status: "captured" });
    const refund = evt?.payload?.refund?.entity;
    if (evt.event === "refund.processed" && refund?.id && refund?.payment_id) {
      if (payment?.id) await recordRazorpayPayment(payment);
      await recordRazorpayRefund(refund);
    }
    const settlement = evt?.payload?.settlement?.entity;
    if (evt.event === "settlement.processed" && settlement?.id) {
      const s = await recordRazorpaySettlement(settlement);
      await reconcileSettlements([s.id]);
    }
  } catch (e) {
    console.error("razorpay webhook: reconciliation record failed", e);
  }
  return NextResponse.json({ ok: true });
}
