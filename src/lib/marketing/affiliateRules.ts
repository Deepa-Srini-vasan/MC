/**
 * Affiliate / influencer commission rules. Pure (no database), tested by src/lib/marketing/affiliates.test.ts.
 * Data and actions are in ./affiliates.ts.
 *
 * Lifecycle of a commission (one per order that used the partner's code):
 *   PENDING  → the order is placed; nothing is owed yet
 *   APPROVED → delivered, the return window is over and no return is open: earned (base less any refunds)
 *   PAID     → included in a payout
 *   VOID     → cancelled / not delivered / fully refunded / the partner's own order
 */

export const COMMISSION_STATUSES = ["PENDING", "APPROVED", "PAID", "VOID"] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];
export const COMMISSION_LABEL: Record<CommissionStatus, string> = { PENDING: "Pending", APPROVED: "Earned, unpaid", PAID: "Paid", VOID: "Not counted" };

/** Days after delivery before a commission is earned (same as the longest return window). */
export const APPROVE_AFTER_DAYS = 7;
export const MAX_COMMISSION_PCT = 50;
const DAY = 86_400_000;

/** Codes partners share: 4–20 letters/digits, upper case. */
export const AFFILIATE_CODE_RE = /^[A-Z0-9]{4,20}$/;
export const cleanCode = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Goods value the commission is paid on: line totals after every discount; no delivery, COD or gift-wrap fees. */
export function commissionBase(o: { subtotalPaise: number; discountPaise: number }) {
  return Math.max(0, o.subtotalPaise - o.discountPaise);
}

export const commissionAmount = (basePaise: number, pct: number) => Math.max(0, Math.round((basePaise * pct) / 100));

const VOID_ORDER: Record<string, string> = { CANCELLED: "Order cancelled", RTO: "Not delivered (returned to us)", REFUNDED: "Order refunded" };

type OrderState = { status: string; deliveredAt: Date | null; refundedPaise: number };

/**
 * Where a PENDING or APPROVED-but-unpaid commission should be now. PAID and VOID never change here
 * (a refund after payment is handled by hand: staff see it on the order).
 */
export function nextCommission(
  c: { status: string; basePaise: number; pct: number },
  o: OrderState,
  openReturns: number,
  now: Date,
): { status: CommissionStatus; basePaise: number; amountPaise: number; voidReason?: string } | null {
  if (c.status !== "PENDING") return null;
  const v = VOID_ORDER[o.status];
  if (v) return { status: "VOID", basePaise: c.basePaise, amountPaise: 0, voidReason: v };
  if (o.status !== "DELIVERED" || !o.deliveredAt) return null;
  if (+now < +o.deliveredAt + APPROVE_AFTER_DAYS * DAY || openReturns > 0) return null;
  const base = Math.max(0, c.basePaise - Math.max(0, o.refundedPaise));
  if (base === 0) return { status: "VOID", basePaise: 0, amountPaise: 0, voidReason: "Fully refunded" };
  return { status: "APPROVED", basePaise: base, amountPaise: commissionAmount(base, c.pct) };
}

/** Is this the partner buying with their own code? Same 10-digit mobile on the account or the delivery address. */
export function isOwnOrder(affiliatePhone: string | null | undefined, phones: (string | null | undefined)[]) {
  const d = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").slice(-10);
  const a = d(affiliatePhone);
  return a.length === 10 && phones.some((p) => d(p) === a);
}

/** Totals for an affiliate's commissions (amounts in paise). */
export function commissionTotals(rows: { status: string; amountPaise: number; basePaise: number; orderDate?: Date }[]) {
  const t = { orders: 0, salesPaise: 0, pendingPaise: 0, earnedPaise: 0, paidPaise: 0 };
  for (const r of rows) {
    if (r.status === "VOID") continue;
    t.orders++;
    t.salesPaise += r.basePaise;
    if (r.status === "PENDING") t.pendingPaise += r.amountPaise;
    else if (r.status === "APPROVED") t.earnedPaise += r.amountPaise;
    else if (r.status === "PAID") t.paidPaise += r.amountPaise;
  }
  return t;
}
