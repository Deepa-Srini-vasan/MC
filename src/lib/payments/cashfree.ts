import type { Order } from "@prisma/client";
import { db } from "@/lib/core/db";
import { markPaid } from "@/lib/orders/orders";
import { gatewayChargePaise } from "@/lib/orders/codRisk";
import { siteUrl } from "@/lib/core/site";
import { RefundRefused, CF_ORDER_ID_RE, cashfreeOrderIdFor, cfAmount, cfCustomerId, cfPhone, orderNumberFromCf, successfulCfPayment } from "@/lib/payments/gatewayRules";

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

class CfError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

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
    throw new CfError(`Cashfree ${init.method ?? "GET"} ${path.split("?")[0]} failed: ${res.status}${msg ? ` ${msg}` : ""}`, res.status);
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

const cfRefundId = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40);
type CfRefund = { cf_refund_id?: string | number; refund_id?: string; refund_status?: string };
const cfRefundResult = (r: CfRefund, refundId: string) => ({ refundId: `cf_rfnd_${r.cf_refund_id ?? r.refund_id ?? refundId}`, status: r.refund_status ?? "PENDING" });

/** A refund by our own refund id, or null when Cashfree has none. Throws when Cashfree can't be asked. */
export async function findCashfreeRefund(cashfreeOrderId: string, refundId: string) {
  try {
    const r = await cf<CfRefund>(`/orders/${encodeURIComponent(cashfreeOrderId)}/refunds/${encodeURIComponent(cfRefundId(refundId))}`);
    return r.refund_status === "CANCELLED" ? null : cfRefundResult(r, refundId);
  } catch (e) {
    if (e instanceof CfError && e.status === 404) return null;
    throw e;
  }
}

/**
 * Refund (Cashfree Refunds API). refund_id must be unique per Cashfree order, so a repeated call with the
 * same id is refused by Cashfree instead of refunding twice. Throws RefundRefused only when it surely wasn't made.
 */
export async function cashfreeRefund(cashfreeOrderId: string, amountPaise: number, refundId: string, note: string) {
  const r = await cf<CfRefund>(`/orders/${encodeURIComponent(cashfreeOrderId)}/refunds`, {
    method: "POST",
    body: { refund_amount: cfAmount(amountPaise), refund_id: cfRefundId(refundId), refund_note: note.slice(0, 100), refund_speed: "STANDARD" },
    timeoutMs: 15_000,
  }).catch((e) => {
    // A plain 4xx is a refusal, except "too slow" and "this refund id already exists" (an earlier try got through).
    if (e instanceof CfError && e.status >= 400 && e.status < 500 && ![408, 409].includes(e.status) && !/exist|duplicate|already/i.test(e.message)) throw new RefundRefused(e.message);
    throw e;
  });
  return cfRefundResult(r, refundId);
}

export type CfConfirm = { ok: true; number: string; already?: boolean } | { ok: false; number?: string; reason: "unknown" | "unpaid" | "error" };

/**
 * Asks Cashfree whether our Cashfree order was paid (for exactly the amount due) and, if so, marks the store
 * order paid and keeps a payment record. Safe to call more than once (return page and webhook both do).
 * Also finds payments made on an earlier Cashfree order (a second tab) and ones that arrive after the order
 * expired: markPaid then marks the order for refund.
 */
export async function confirmCashfreeOrder(cashfreeOrderId: string): Promise<CfConfirm> {
  if (!CF_ORDER_ID_RE.test(cashfreeOrderId)) return { ok: false, reason: "unknown" };
  const number = orderNumberFromCf(cashfreeOrderId);
  const order = (await db.order.findFirst({ where: { cashfreeOrderId } })) ?? (number ? await db.order.findUnique({ where: { number } }) : null);
  if (!order) return { ok: false, reason: "unknown" };
  const waiting = order.status === "PENDING_PAYMENT" && order.paymentStatus !== "PAID";
  const paidRef = order.paymentMethod === "COD" ? order.codAdvanceRef : order.paymentRef;
  if (!waiting && order.cashfreeOrderId === cashfreeOrderId && paidRef?.startsWith("cf_")) return { ok: true, number: order.number, already: true };
  try {
    const payments = await cf<CfPayment[]>(`/orders/${encodeURIComponent(cashfreeOrderId)}/payments`);
    const due = gatewayChargePaise(order);
    const paid = successfulCfPayment(payments, due);
    if (!paid) return waiting ? { ok: false, number: order.number, reason: "unpaid" } : { ok: true, number: order.number, already: true };
    const ref = `cf_${paid.paymentId}`;
    const after = await markPaid(order.id, ref);
    // Refunds need the Cashfree order that was really paid, which may be an earlier one.
    if (after && (after.paymentRef === ref || after.codAdvanceRef === ref) && after.cashfreeOrderId !== cashfreeOrderId) {
      await db.order.update({ where: { id: order.id }, data: { cashfreeOrderId } });
    }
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
