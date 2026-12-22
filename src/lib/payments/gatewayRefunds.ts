import type { Order } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { gatewayChargePaise } from "@/lib/orders/codRisk";
import { cashfreeEnabled, razorpayEnabled, testPaymentsEnabled } from "@/lib/payments/payments";
import { cashfreeRefund } from "@/lib/payments/cashfree";

/**
 * Refunds sent back to the customer's card / UPI / bank through the gateway they paid with (Razorpay or
 * Cashfree), from the staff refund form ("Payment gateway (automatic)"). src/lib/orders/refunds.ts records it.
 * In local development without gateway keys, orders paid on the test payment screen get a simulated refund.
 */

export type RefundGateway = "RAZORPAY" | "CASHFREE" | "TEST";
export type GatewayRefundPlan = { gateway: RefundGateway; paymentId: string; cashfreeOrderId: string | null; maxPaise: number };

/** The payment reference that took money online: the full payment, or the COD advance. */
const onlineRef = (o: Pick<Order, "paymentMethod" | "paymentRef" | "codAdvanceRef" | "codAdvancePaid">) =>
  o.paymentMethod === "COD" ? (o.codAdvancePaid ? o.codAdvanceRef : null) : o.paymentRef;

export function gatewayOf(ref: string | null | undefined): RefundGateway | null {
  if (!ref) return null;
  if (ref.startsWith("pay_")) return "RAZORPAY";
  if (ref.startsWith("cf_")) return "CASHFREE";
  if (ref.startsWith("test_")) return "TEST";
  return null;
}

/** Whether, and up to how much, this order can be refunded automatically through its gateway. */
export async function gatewayRefundPlan(o: Order): Promise<GatewayRefundPlan | { error: string }> {
  const ref = onlineRef(o);
  const gateway = gatewayOf(ref);
  if (!ref || !gateway) return { error: "This order wasn't paid online through Razorpay or Cashfree, so it can't be refunded automatically. Choose UPI or bank transfer and refund by hand." };
  if (gateway === "RAZORPAY" && !razorpayEnabled()) return { error: "Razorpay keys aren't set on this server." };
  if (gateway === "CASHFREE" && (!cashfreeEnabled() || !o.cashfreeOrderId)) return { error: "Cashfree isn't set up on this server, or the Cashfree order id is missing." };
  if (gateway === "TEST" && !testPaymentsEnabled()) return { error: "Test payments can't be refunded here." };
  const earlier = await db.gatewayPayment.aggregate({ where: { orderId: o.id, kind: "REFUND", status: { not: "failed" } }, _sum: { amountPaise: true } });
  const maxPaise = Math.max(0, gatewayChargePaise(o) - (earlier._sum.amountPaise ?? 0));
  if (maxPaise <= 0) return { error: "Everything paid online on this order has already been refunded through the gateway." };
  return { gateway, paymentId: ref, cashfreeOrderId: o.cashfreeOrderId, maxPaise };
}

async function razorpayRefund(paymentId: string, amountPaise: number, receipt: string) {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refund`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount: amountPaise, speed: "normal", receipt }),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { id?: string; status?: string; error?: { description?: string } };
  if (!res.ok || !j.id) throw new Error(j.error?.description || `Razorpay refund failed (${res.status})`);
  return { refundId: j.id, status: j.status ?? "pending" };
}

export type GatewayRefundResult = { ok: true; refundId: string; status: string; gateway: RefundGateway } | { ok: false; error: string };

/**
 * Sends one refund. A lock row (unique per order and refund state) stops a double click or two staff
 * from sending the same refund twice while the first is still in flight.
 */
export async function refundThroughGateway(o: Order, amountPaise: number, note: string): Promise<GatewayRefundResult> {
  const plan = await gatewayRefundPlan(o);
  if ("error" in plan) return { ok: false, error: plan.error };
  if (amountPaise > plan.maxPaise) return { ok: false, error: `Only ₹${(plan.maxPaise / 100).toFixed(2)} was paid online and is still refundable through the gateway. Refund the rest another way.` };

  const lockId = `lock_refund_${o.id}_${o.refundedPaise}`;
  await db.gatewayPayment.deleteMany({ where: { paymentId: { startsWith: `lock_refund_${o.id}_` }, createdAt: { lt: new Date(Date.now() - 10 * 60_000) } } });
  try {
    await db.gatewayPayment.create({ data: { gateway: "LOCK", paymentId: lockId, kind: "LOCK", orderId: o.id, amountPaise, status: "pending", capturedAt: new Date() } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, error: "A refund for this order is already being sent. Wait a minute and reload the page." };
    throw e;
  }
  try {
    const receipt = `${o.number}-R${o.refundedPaise + amountPaise}`.slice(0, 40);
    let sent: { refundId: string; status: string };
    if (plan.gateway === "RAZORPAY") sent = await razorpayRefund(plan.paymentId, amountPaise, receipt);
    else if (plan.gateway === "CASHFREE") sent = await cashfreeRefund(plan.cashfreeOrderId!, amountPaise, receipt, note);
    else sent = { refundId: `test_rfnd_${Date.now()}`, status: "processed" };
    await db.gatewayPayment.create({
      data: { gateway: plan.gateway, paymentId: sent.refundId, kind: "REFUND", orderId: o.id, amountPaise, status: sent.status.toLowerCase(), capturedAt: new Date() },
    }).catch((e) => console.error("gateway refund record failed", e));
    return { ok: true, refundId: sent.refundId, status: sent.status, gateway: plan.gateway };
  } catch (e) {
    return { ok: false, error: `The gateway didn't accept the refund: ${e instanceof Error ? e.message : String(e)}. Nothing was refunded.` };
  } finally {
    await db.gatewayPayment.deleteMany({ where: { paymentId: lockId } }).catch(() => {});
  }
}
