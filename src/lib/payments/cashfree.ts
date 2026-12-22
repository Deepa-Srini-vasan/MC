import type { Order } from "@prisma/client";
import { db } from "@/lib/core/db";
import { markPaid } from "@/lib/orders/orders";
import { gatewayChargePaise } from "@/lib/orders/codRisk";
import { siteUrl } from "@/lib/core/site";
import { CF_ORDER_ID_RE, cashfreeOrderIdFor, cfAmount, cfCustomerId, cfPhone, successfulCfPayment } from "@/lib/payments/gatewayRules";

/**
 * Cashfree Payment Gateway (Orders API, version 2023-08-01). Keys in .env: CASHFREE_APP_ID,
 * CASHFREE_SECRET_KEY and CASHFREE_ENV=production (anything else uses the sandbox). The customer pays on
 * Cashfree's page and comes back to /api/payments/cashfree/return, which checks the order with Cashfree;
 * the webhook (/api/payments/cashfree/webhook) confirms it even if they never come back.
 * Refunds go back through Cashfree from the staff refund form (cashfreeRefund, src/lib/payments/gatewayRefunds.ts).
 */

const API_VERSION = "2023-08-01";
export const cashfreeMode = () => (process.env.CASHFREE_ENV === "production" ? "production" : "sandbox");
const base = () => (cashfreeMode() === "production" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg");

async function cf<T>(path: string, init: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    method: init.method ?? "GET",
    headers: {
      "x-client-id": process.env.CASHFREE_APP_ID ?? "",
      "x-client-secret": process.env.CASHFREE_SECRET_KEY ?? "",
      "x-api-version": API_VERSION,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(init.timeoutMs ?? 10_000),
    cache: "no-store",
  });
  if (!res.ok) {
    const msg = await res.json().then((j: { message?: string }) => j.message).catch(() => "");
    throw new Error(`Cashfree ${init.method ?? "GET"} ${path.split("?")[0]} failed: ${res.status}${msg ? ` ${msg}` : ""}`);
  }
  return (await res.json()) as T;
}

type CfOrder = { order_id: string; order_status: string; order_amount: number; payment_session_id?: string };
type CfPayment = { cf_payment_id?: string | number; payment_status?: string; payment_amount?: number | string; payment_group?: string };

/**
 * A payment session for one of our orders. A new Cashfree order is made each time (Cashfree order ids
 * can't be reused once expired), and remembered on the order so the webhook and return page can find it.
 */
export async function createCashfreeSession(order: Order, email?: string | null) {
  const amount = gatewayChargePaise(order);
  const orderId = cashfreeOrderIdFor(order.number);
  const created = await cf<CfOrder>("/orders", {
    method: "POST",
    body: {
      order_id: orderId,
      order_amount: cfAmount(amount),
      order_currency: "INR",
      customer_details: { customer_id: cfCustomerId(order.userId), customer_phone: cfPhone(order.shipPhone), customer_name: order.shipName.slice(0, 100), ...(email ? { customer_email: email } : {}) },
      order_meta: {
        return_url: `${siteUrl()}/api/payments/cashfree/return?order_id={order_id}`,
        notify_url: `${siteUrl()}/api/payments/cashfree/webhook`,
      },
      order_note: `Nutri Foodzee order ${order.number}`,
    },
  });
  if (!created.payment_session_id) throw new Error("Cashfree did not return a payment session");
  await db.order.update({ where: { id: order.id }, data: { cashfreeOrderId: orderId } });
  return { sessionId: created.payment_session_id, amount, orderId, mode: cashfreeMode() };
}

/**
 * Refund (Cashfree Refunds API). refund_id must be unique per Cashfree order, so a repeated call with the
 * same id is refused by Cashfree instead of refunding twice.
 */
export async function cashfreeRefund(cashfreeOrderId: string, amountPaise: number, refundId: string, note: string) {
  const r = await cf<{ cf_refund_id?: string | number; refund_id?: string; refund_status?: string }>(`/orders/${encodeURIComponent(cashfreeOrderId)}/refunds`, {
    method: "POST",
    body: { refund_amount: cfAmount(amountPaise), refund_id: refundId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40), refund_note: note.slice(0, 100), refund_speed: "STANDARD" },
    timeoutMs: 15_000,
  });
  return { refundId: `cf_rfnd_${r.cf_refund_id ?? r.refund_id ?? refundId}`, status: r.refund_status ?? "PENDING" };
}

export type CfConfirm = { ok: true; number: string; already?: boolean } | { ok: false; number?: string; reason: "unknown" | "unpaid" | "error" };

/**
 * Asks Cashfree whether our Cashfree order was paid (for exactly the amount due) and, if so, marks the store
 * order paid and keeps a payment record. Safe to call more than once (return page and webhook both do).
 */
export async function confirmCashfreeOrder(cashfreeOrderId: string): Promise<CfConfirm> {
  if (!CF_ORDER_ID_RE.test(cashfreeOrderId)) return { ok: false, reason: "unknown" };
  const order = await db.order.findFirst({ where: { cashfreeOrderId } });
  if (!order) return { ok: false, reason: "unknown" };
  if (order.paymentStatus === "PAID" || order.status !== "PENDING_PAYMENT") return { ok: true, number: order.number, already: true };
  try {
    const payments = await cf<CfPayment[]>(`/orders/${encodeURIComponent(cashfreeOrderId)}/payments`);
    const due = gatewayChargePaise(order);
    const paid = successfulCfPayment(payments, due);
    if (!paid) return { ok: false, number: order.number, reason: "unpaid" };
    const ref = `cf_${paid.paymentId}`;
    await markPaid(order.id, ref);
    await db.gatewayPayment.upsert({
      where: { paymentId: ref },
      // Cashfree's fee isn't fetched; settlements and fee reports stay in the Cashfree dashboard.
      create: { gateway: "CASHFREE", paymentId: ref, kind: "PAYMENT", orderId: order.id, amountPaise: due, method: paid.method, status: "captured", capturedAt: new Date() },
      update: {},
    }).catch((e) => console.error("cashfree payment record failed", e));
    return { ok: true, number: order.number };
  } catch (e) {
    console.error("cashfree confirm failed", e);
    return { ok: false, number: order.number, reason: "error" };
  }
}
