import { db } from "@/lib/core/db";
import { razorpayEnabled } from "@/lib/payments/payments";

/**
 * Pulls payments, refunds and settlements from Razorpay into GatewayPayment / Settlement so the
 * Payments page can reconcile payouts. Also holds the helpers the checkout routes and webhook use
 * to record what Razorpay tells them. Nothing here is called unless Razorpay keys are set.
 *
 * Amounts from Razorpay are already in paise. Timestamps are unix seconds.
 * TODO(verify against Razorpay docs): field names below were written from the Payments,
 * Refunds, Settlements and Settlement Recon API references — confirm them with a test account.
 */

const API = "https://api.razorpay.com/v1";

export type RzpPayment = {
  id: string;
  amount: number;
  status: string; // created | authorized | captured | refunded | failed
  order_id?: string | null;
  method?: string | null;
  // TODO(verify): Razorpay's `fee` INCLUDES the GST on the fee; `tax` is that GST part.
  fee?: number | null;
  tax?: number | null;
  created_at: number;
};
export type RzpRefund = { id: string; amount: number; payment_id: string; status: string; created_at: number; fee?: number | null; tax?: number | null };
export type RzpSettlement = { id: string; amount: number; status: string; fees?: number | null; tax?: number | null; utr?: string | null; created_at: number };
/** One line of /v1/settlements/recon/combined. TODO(verify): field names. */
type ReconItem = {
  entity_id: string;
  type: string; // payment | refund | adjustment | transfer ...
  amount?: number;
  fee?: number | null;
  tax?: number | null;
  settled?: boolean;
  settlement_id?: string | null;
  settled_at?: number | null;
  settlement_utr?: string | null;
  payment_id?: string | null; // for refunds
  order_id?: string | null;
  method?: string | null;
  created_at?: number;
};

const authHeader = () => "Basic " + Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");

async function rzp<T>(path: string, timeoutMs = 15_000): Promise<T> {
  if (!razorpayEnabled()) throw new Error("Razorpay keys are not set");
  let res: Response;
  try {
    res = await fetch(API + path, { headers: { Authorization: authHeader() }, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new Error("Couldn't reach Razorpay (network problem or timeout)");
  }
  if (res.status === 401) throw new Error("Razorpay rejected the API keys (check RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)");
  if (!res.ok) throw new Error(`Razorpay returned an error (${res.status}) for ${path.split("?")[0]}`);
  return (await res.json()) as T;
}

/** Reads every page of a Razorpay collection (100 per page, capped so a bad loop can't run forever). */
async function listAll<T>(path: string, params: Record<string, string | number>): Promise<T[]> {
  const out: T[] = [];
  for (let page = 0; page < 50; page++) {
    const q = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), count: "100", skip: String(page * 100) });
    const body = await rzp<{ items?: T[] }>(`${path}?${q}`);
    const items = body.items ?? [];
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

/** Razorpay's fee includes GST; we store the fee without GST and the GST separately. TODO(verify). */
export function splitFee(fee?: number | null, tax?: number | null) {
  const t = Math.max(0, Math.round(tax ?? 0));
  return { feePaise: Math.max(0, Math.round(fee ?? 0) - t), taxPaise: t };
}

const at = (unix?: number | null) => (unix ? new Date(unix * 1000) : new Date());

/** Saves a Razorpay payment. Fee/tax are only overwritten when Razorpay sent them. */
export async function recordRazorpayPayment(p: RzpPayment, fallbackOrderId?: string) {
  if (!["captured", "refunded"].includes(p.status)) return null; // only money that actually arrived
  const order = p.order_id ? await db.order.findFirst({ where: { gatewayOrderId: p.order_id }, select: { id: true } }) : null;
  const orderId = order?.id ?? fallbackOrderId ?? null;
  const hasFee = p.fee !== undefined && p.fee !== null;
  const fee = splitFee(p.fee, p.tax);
  return db.gatewayPayment.upsert({
    where: { paymentId: p.id },
    create: {
      gateway: "RAZORPAY", paymentId: p.id, kind: "PAYMENT", orderId, amountPaise: p.amount, ...fee,
      method: p.method ?? null, status: p.status, capturedAt: at(p.created_at),
    },
    update: { amountPaise: p.amount, status: p.status, ...(p.method ? { method: p.method } : {}), ...(orderId ? { orderId } : {}), ...(hasFee ? fee : {}) },
  });
}

export async function recordRazorpayRefund(r: RzpRefund) {
  const parent = await db.gatewayPayment.findUnique({ where: { paymentId: r.payment_id }, select: { orderId: true, method: true } });
  const hasFee = r.fee !== undefined && r.fee !== null;
  const fee = splitFee(r.fee, r.tax);
  return db.gatewayPayment.upsert({
    where: { paymentId: r.id },
    create: {
      gateway: "RAZORPAY", paymentId: r.id, kind: "REFUND", orderId: parent?.orderId ?? null, amountPaise: r.amount, ...fee,
      method: parent?.method ?? null, status: r.status, capturedAt: at(r.created_at),
    },
    update: { amountPaise: r.amount, status: r.status, ...(parent?.orderId ? { orderId: parent.orderId } : {}), ...(hasFee ? fee : {}) },
  });
}

export async function recordRazorpaySettlement(s: RzpSettlement) {
  const fee = splitFee(s.fees, s.tax);
  const data = { amountPaise: s.amount, feesPaise: fee.feePaise, taxPaise: fee.taxPaise, utr: s.utr ?? null, settledAt: at(s.created_at) };
  return db.settlement.upsert({
    where: { settlementId: s.id },
    create: { gateway: "RAZORPAY", settlementId: s.id, ...data },
    update: data,
  });
}

/**
 * After checkout signature verification: fetch the payment to get its fee and method. If Razorpay
 * can't be reached, records the payment without a fee (the webhook or a sync fills it in later).
 * Never throws — recording must not break the customer's checkout.
 */
export async function recordCheckoutPayment(orderId: string | null, paymentId: string, amountPaise: number) {
  try {
    const p = await rzp<RzpPayment>(`/payments/${encodeURIComponent(paymentId)}`, 4_000); // keep checkout snappy
    if (await recordRazorpayPayment(p, orderId ?? undefined)) return;
  } catch (e) {
    console.error("razorpay payment fetch failed", e);
  }
  try {
    await db.gatewayPayment.upsert({
      where: { paymentId },
      create: { gateway: "RAZORPAY", paymentId, kind: "PAYMENT", orderId, amountPaise, status: "captured", capturedAt: new Date() },
      update: {},
    });
  } catch (e) {
    console.error("gateway payment record failed", e);
  }
}

const DAY = 86_400_000;
const istParts = (d: Date) => {
  const s = new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10).split("-").map(Number);
  return { year: s[0], month: s[1], day: s[2] };
};

export type SyncResult = { payments: number; refunds: number; settlements: number; linked: number; errors: string[] };

/**
 * Pulls one window (max 31 days) from Razorpay. Each step is independent: if one call fails the
 * others still run, and the failure is returned as a plain-English message.
 */
export async function syncFromRazorpay(fromDate: Date, toDate: Date): Promise<SyncResult> {
  const result: SyncResult = { payments: 0, refunds: 0, settlements: 0, linked: 0, errors: [] };
  if (!razorpayEnabled()) {
    result.errors.push("Razorpay keys are not set, so there is nothing to sync.");
    return result;
  }
  const to = Math.min(toDate.getTime(), Date.now());
  const from = Math.max(fromDate.getTime(), to - 31 * DAY);
  const window = { from: Math.floor(from / 1000), to: Math.floor(to / 1000) };

  try {
    // TODO(verify): GET /v1/payments supports from/to/count/skip and returns fee & tax on each item.
    for (const p of await listAll<RzpPayment>("/payments", window)) if (await recordRazorpayPayment(p)) result.payments++;
  } catch (e) {
    result.errors.push(`Payments: ${(e as Error).message}`);
  }
  try {
    // TODO(verify): GET /v1/refunds lists all refunds (not just one payment's).
    for (const r of await listAll<RzpRefund>("/refunds", window)) {
      if (r.status === "failed") continue;
      await recordRazorpayRefund(r);
      result.refunds++;
    }
  } catch (e) {
    result.errors.push(`Refunds: ${(e as Error).message}`);
  }
  try {
    for (const s of await listAll<RzpSettlement>("/settlements", window)) {
      await recordRazorpaySettlement(s);
      result.settlements++;
    }
  } catch (e) {
    result.errors.push(`Settlements: ${(e as Error).message}`);
  }

  // Line items per settlement day: tells us which payment/refund went into which payout.
  // TODO(verify): /v1/settlements/recon/combined?year&month&day — day is the settlement date (IST).
  const known = new Map<string, string>(); // setl_xxx → our Settlement.id
  for (let t = from; t <= to + DAY - 1; t += DAY) {
    const d = istParts(new Date(Math.min(t, to)));
    try {
      const items = await listAll<ReconItem>("/settlements/recon/combined", d);
      for (const it of items) {
        if (!it.settled || !it.settlement_id || !it.entity_id) continue;
        let sid = known.get(it.settlement_id);
        if (!sid) {
          const existing = await db.settlement.findUnique({ where: { settlementId: it.settlement_id }, select: { id: true } });
          const s = existing ?? (await recordRazorpaySettlement(await rzp<RzpSettlement>(`/settlements/${encodeURIComponent(it.settlement_id)}`)));
          sid = s.id;
          known.set(it.settlement_id, sid);
        }
        if (it.type === "payment") {
          await recordRazorpayPayment({ id: it.entity_id, amount: it.amount ?? 0, status: "captured", order_id: it.order_id, method: it.method, fee: it.fee, tax: it.tax, created_at: it.created_at ?? 0 })
            .catch(() => null);
        } else if (it.type === "refund" && it.payment_id) {
          await recordRazorpayRefund({ id: it.entity_id, amount: it.amount ?? 0, payment_id: it.payment_id, status: "processed", fee: it.fee, tax: it.tax, created_at: it.created_at ?? 0 })
            .catch(() => null);
        } else continue; // adjustments/transfers aren't tracked here; they show up as a mismatch note
        const r = await db.gatewayPayment.updateMany({ where: { paymentId: it.entity_id }, data: { settlementId: sid } });
        result.linked += r.count;
      }
    } catch (e) {
      result.errors.push(`Settlement line items for ${d.day}/${d.month}/${d.year}: ${(e as Error).message}`);
      if (result.errors.length > 6) break; // Razorpay is clearly unhappy; stop hammering it
    }
  }
  return result;
}
