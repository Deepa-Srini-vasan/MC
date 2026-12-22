import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { ownOrderWhere } from "@/lib/orders/guestOrders"; // own order, or one this browser placed as a guest
import { testPaymentsEnabled } from "@/lib/payments/payments";
import { markPaid, changeOrderStatus } from "@/lib/orders/orders";
import { recordTestPayment } from "@/lib/payments/reconcile";
import { gatewayChargePaise } from "@/lib/orders/codRisk";

/** Local development only: simulates the payment gateway's success or failure. */
export async function POST(req: Request) {
  if (!testPaymentsEnabled()) return NextResponse.json({ error: "Test payments are disabled" }, { status: 404 });
  const { number, outcome } = await req.json().catch(() => ({}));
  const where = await ownOrderWhere(String(number));
  const order = where ? await db.order.findFirst({ where }) : null;
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if (outcome === "success") {
    const ref = `test_pay_${Date.now()}`;
    const paid = await markPaid(order.id, ref);
    // Record it like a gateway payment (simulated 2% fee + GST) so reconciliation can be tried in development.
    // Partial COD: only the advance was charged (its reference is codAdvanceRef).
    if (paid?.paymentRef === ref || paid?.codAdvanceRef === ref) await recordTestPayment(order.id, ref, gatewayChargePaise(order));
  } else if (order.status === "PENDING_PAYMENT") {
    await db.orderEvent.create({ data: { orderId: order.id, status: "PENDING_PAYMENT", actor: "system", note: "Payment failed (test)" } });
  }
  if (outcome === "abandon" && order.status === "PENDING_PAYMENT") await changeOrderStatus(order.id, "CANCELLED", "system", { note: "Payment not completed" });
  return NextResponse.json({ ok: true });
}
