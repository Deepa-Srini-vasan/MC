import crypto from "node:crypto";
import { db } from "@/lib/core/db";
import { siteUrl } from "@/lib/core/site";
import { OPEN_STATUSES } from "@/lib/orders/returns";
import { commissionAmount, commissionBase, commissionTotals, isOwnOrder, nextCommission } from "@/lib/marketing/affiliateRules";

/**
 * Affiliates / influencers (Admin → Affiliates). Each partner has a coupon code; an order that used it
 * gets one AffiliateCommission row (recordAffiliateSale, called by createOrder). The hourly follow-ups job
 * moves commissions along (syncAffiliateCommissions); staff pay what's earned (recordAffiliatePayout).
 * Attribution is by the code on the order only: the share link /r/<code> just fills in the code at
 * checkout, so there is no hidden tracking and a customer always sees which code they used.
 * Rules: src/lib/marketing/affiliateRules.ts.
 */

export const newStatsToken = () => crypto.randomBytes(18).toString("base64url");
export const partnerUrl = (token: string) => `${siteUrl()}/partner/${token}`;
export const shareUrl = (code: string) => `${siteUrl()}/r/${encodeURIComponent(code)}`;

/** Creates the commission row for a new order that used a partner's code. Never throws. */
export async function recordAffiliateSale(orderId: string) {
  try {
    const o = await db.order.findUnique({
      where: { id: orderId },
      select: { id: true, number: true, createdAt: true, couponCode: true, subtotalPaise: true, discountPaise: true, shipPhone: true, user: { select: { phone: true } } },
    });
    if (!o?.couponCode) return null;
    const a = await db.affiliate.findFirst({ where: { coupon: { code: o.couponCode } }, select: { id: true, phone: true, commissionPct: true } });
    if (!a) return null;
    const base = commissionBase(o);
    const own = isOwnOrder(a.phone, [o.user.phone, o.shipPhone]);
    return await db.affiliateCommission.upsert({
      where: { orderId: o.id },
      update: {},
      create: {
        affiliateId: a.id, orderId: o.id, orderNumber: o.number, orderDate: o.createdAt, basePaise: base, pct: a.commissionPct,
        amountPaise: own ? 0 : commissionAmount(base, a.commissionPct),
        status: own ? "VOID" : "PENDING", voidReason: own ? "Partner's own order" : null,
      },
    });
  } catch (e) {
    console.warn(`[affiliates] couldn't record the sale for order ${orderId}: ${e instanceof Error ? e.message : e}`);
    return null;
  }
}

/** Moves pending commissions on: void for cancelled/undelivered orders, earned once delivered and the return window is over. */
export async function syncAffiliateCommissions(now = new Date()) {
  const pending = await db.affiliateCommission.findMany({ where: { status: "PENDING" }, select: { id: true, orderId: true, status: true, basePaise: true, pct: true }, take: 1000 });
  if (!pending.length) return { approved: 0, voided: 0 };
  const orders = await db.order.findMany({
    where: { id: { in: pending.map((p) => p.orderId) } },
    select: { id: true, status: true, deliveredAt: true, refundedPaise: true, _count: { select: { returns: { where: { status: { in: OPEN_STATUSES } } } } } },
  });
  const byId = new Map(orders.map((o) => [o.id, o]));
  let approved = 0, voided = 0;
  for (const c of pending) {
    const o = byId.get(c.orderId);
    if (!o) continue;
    const next = nextCommission(c, o, o._count.returns, now);
    if (!next) continue;
    const r = await db.affiliateCommission.updateMany({
      where: { id: c.id, status: "PENDING" },
      data: { status: next.status, basePaise: next.basePaise, amountPaise: next.amountPaise, voidReason: next.voidReason ?? null, approvedAt: next.status === "APPROVED" ? now : null },
    });
    if (r.count) {
      if (next.status === "APPROVED") approved++;
      else voided++;
    }
  }
  return { approved, voided };
}

/** Pays everything earned and unpaid in one payout. Returns null when nothing is owed. */
export async function recordAffiliatePayout(affiliateId: string, staff: string, reference: string | null, note: string | null) {
  return db.$transaction(async (tx) => {
    const due = await tx.affiliateCommission.findMany({ where: { affiliateId, status: "APPROVED", payoutId: null }, select: { id: true, amountPaise: true } });
    const amount = due.reduce((s, c) => s + c.amountPaise, 0);
    if (!due.length || amount <= 0) return null;
    const payout = await tx.affiliatePayout.create({ data: { affiliateId, amountPaise: amount, reference, note, createdBy: staff } });
    const r = await tx.affiliateCommission.updateMany({ where: { id: { in: due.map((d) => d.id) }, status: "APPROVED", payoutId: null }, data: { status: "PAID", payoutId: payout.id } });
    if (r.count !== due.length) throw new Error("Commissions changed while paying. Please try again.");
    return { payout, count: due.length };
  });
}

/** Totals per affiliate for the admin list. */
export async function affiliateSummaries() {
  const [affs, rows] = await Promise.all([
    db.affiliate.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "desc" }], include: { coupon: true } }),
    db.affiliateCommission.findMany({ select: { affiliateId: true, status: true, amountPaise: true, basePaise: true } }),
  ]);
  return affs.map((a) => ({ ...a, totals: commissionTotals(rows.filter((r) => r.affiliateId === a.id)) }));
}

/** What the partner sees on /partner/<token>: no customer details, only their numbers. */
export async function partnerView(token: string) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const a = await db.affiliate.findUnique({ where: { statsToken: token }, include: { coupon: true } });
  if (!a) return null;
  const [rows, payouts] = await Promise.all([
    db.affiliateCommission.findMany({ where: { affiliateId: a.id }, orderBy: { orderDate: "desc" }, select: { id: true, orderDate: true, basePaise: true, amountPaise: true, status: true }, take: 500 }),
    db.affiliatePayout.findMany({ where: { affiliateId: a.id }, orderBy: { paidAt: "desc" }, select: { id: true, amountPaise: true, paidAt: true }, take: 50 }),
  ]);
  return { affiliate: a, totals: commissionTotals(rows), rows, payouts };
}
