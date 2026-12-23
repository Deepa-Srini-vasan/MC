import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { findDuplicate, CHECKOUT_WARN_MS, type DupLine, type DupOrder } from "@/lib/orders/duplicateOrders";
import { reportError } from "@/lib/core/monitor";
import { isPriority, PRIORITY_LABEL, TAG_COLORS, tagClass } from "@/lib/orders/orderTagStyle";

export { isPriority, PRIORITY_LABEL, TAG_COLORS, tagClass };

/**
 * Order tags and priority. Staff manage tags on Admin → Orders → Tags; rules add the automatic ones
 * (AUTO_TAGS) when an order is created (applyOrderRules, called by createOrder), and the duplicate
 * check (src/lib/orders/duplicateOrders.ts) runs at the same time. Priority: 0 normal, 1 high, 2 urgent.
 */

export const AUTO_TAGS = {
  FIRST_ORDER: { name: "First order", color: "green", hint: "The customer's first order that wasn't cancelled (unpaid online attempts don't count)." },
  VIP: { name: "VIP", color: "purple", hint: "Gold or Platinum loyalty tier, or lifetime delivered spend at or above the Platinum threshold." },
  GIFT: { name: "Gift", color: "pink", hint: "Gift wrap or a gift message." },
  SUBSCRIPTION: { name: "Subscription", color: "mint", hint: "A subscription renewal." },
  B2B: { name: "B2B", color: "gold", hint: "A business order." },
  LOCAL: { name: "Local delivery", color: "blue", hint: "Delivered by our own riders." },
  HIGH_VALUE: { name: "High value", color: "gold", hint: "Total at or above the High value setting." },
  DUPLICATE: { name: "Possible duplicate", color: "red", hint: "Looks like an order the same customer placed shortly before. Check it on the order page." },
} as const;
export type AutoTag = keyof typeof AUTO_TAGS;

/** Packing queues: urgent first, then high, then oldest. */
export const PRIORITY_ORDER: Prisma.OrderOrderByWithRelationInput[] = [{ priority: "desc" }, { createdAt: "asc" }];

/** Cancel reason stored when staff cancel a flagged duplicate (shown in Reports like the other reasons). */
export const DUPLICATE_CANCEL_REASON = "DUPLICATE";

/** Tag rows for an auto rule, created on first use. A staff tag with the same name is adopted. */
export async function ensureAutoTag(key: AutoTag) {
  const found = await db.orderTag.findUnique({ where: { auto: key } });
  if (found) return found;
  const def = AUTO_TAGS[key];
  try {
    const byName = await db.orderTag.findUnique({ where: { name: def.name } });
    if (byName) return await db.orderTag.update({ where: { id: byName.id }, data: { auto: key } });
    return await db.orderTag.create({ data: { name: def.name, color: def.color, auto: key } });
  } catch {
    // Two orders at once: the other one created it.
    return db.orderTag.findUniqueOrThrow({ where: { auto: key } });
  }
}

/** Is the customer a VIP: Gold/Platinum tier, or lifetime delivered retail spend at or above the Platinum threshold. */
async function isVip(userId: string, platinumPaise: number) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { loyaltyTier: true } });
  if (u && (u.loyaltyTier === "GOLD" || u.loyaltyTier === "PLATINUM")) return true;
  if (platinumPaise <= 0) return false;
  const r = await db.order.aggregate({
    where: { userId, channel: "RETAIL", status: { in: ["DELIVERED", "RETURN_REQUESTED"] } },
    _sum: { totalPaise: true, refundedPaise: true },
  });
  return (r._sum.totalPaise ?? 0) - (r._sum.refundedPaise ?? 0) >= platinumPaise;
}

const dupSelect = {
  id: true, number: true, userId: true, shipPhone: true, shipPincode: true, status: true, paymentMethod: true, paymentStatus: true, createdAt: true,
  items: { select: { variantId: true, qty: true, isFreeGift: true } },
} satisfies Prisma.OrderSelect;
type DupRow = Prisma.OrderGetPayload<{ select: typeof dupSelect }>;
const toDup = (o: DupRow): DupOrder => ({ ...o, lines: o.items });

/** Recent orders by the same customer, or to the same phone + pincode (pre-filter for findDuplicate). */
async function recentSameBuyer(o: { id?: string; userId: string; shipPhone: string; shipPincode: string; createdAt: Date }, windowMs: number) {
  const rows = await db.order.findMany({
    where: {
      ...(o.id ? { id: { not: o.id } } : {}),
      status: { not: "CANCELLED" },
      createdAt: { gte: new Date(o.createdAt.getTime() - windowMs), lte: o.createdAt },
      OR: [{ userId: o.userId }, { shipPhone: o.shipPhone, shipPincode: o.shipPincode }],
    },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: dupSelect,
  });
  return rows.map(toDup);
}

/**
 * Automatic tags, VIP priority and the duplicate check for a new order. Called by createOrder after
 * the order is saved; never throws (a tagging problem must not fail an order).
 */
export async function applyOrderRules(orderId: string) {
  try {
    const s = await getSettings();
    const o = await db.order.findUnique({ where: { id: orderId }, select: { ...dupSelect, totalPaise: true, giftWrap: true, giftMessage: true, subscriptionId: true, quoteId: true, channel: true, deliveryMode: true } });
    if (!o) return;
    const tags: AutoTag[] = [];
    let priority = 0;
    if (s.orderAutoTagsOn === 1) {
      const earlier = await db.order.count({
        where: { userId: o.userId, id: { not: o.id }, status: { not: "CANCELLED" }, NOT: { status: "PENDING_PAYMENT", OR: [{ paymentMethod: "ONLINE", paymentStatus: "PENDING" }, { paymentStatus: "ADVANCE_DUE" }] } },
      });
      if (earlier === 0) tags.push("FIRST_ORDER");
      if (o.giftWrap || o.giftMessage) tags.push("GIFT");
      if (o.subscriptionId) tags.push("SUBSCRIPTION");
      if (o.channel === "B2B") tags.push("B2B");
      if (o.deliveryMode === "LOCAL") tags.push("LOCAL");
      if (s.highValueOrderPaise > 0 && o.totalPaise >= s.highValueOrderPaise) tags.push("HIGH_VALUE");
    }
    const vip = (s.orderAutoTagsOn === 1 || s.vipPriorityOn === 1) && o.channel === "RETAIL" && (await isVip(o.userId, s.tierPlatinumPaise));
    if (vip && s.orderAutoTagsOn === 1) tags.push("VIP");
    if (vip && s.vipPriorityOn === 1) priority = 1;

    // Duplicate check: website and staff-entered orders (not subscription renewals or accepted quotes).
    let dup: DupOrder | null = null;
    const windowMs = s.duplicateWindowMinutes * 60_000;
    if (windowMs > 0 && !o.subscriptionId && !o.quoteId) {
      dup = findDuplicate(toDup(o), await recentSameBuyer(o, windowMs), windowMs);
      if (dup) tags.push("DUPLICATE");
    }

    const tagRows = await Promise.all(tags.map((k) => ensureAutoTag(k)));
    await db.$transaction([
      ...tagRows.map((t) => db.orderTagLink.upsert({ where: { orderId_tagId: { orderId: o.id, tagId: t.id } }, update: {}, create: { orderId: o.id, tagId: t.id, addedBy: "system" } })),
      ...(priority || dup
        ? [db.order.update({ where: { id: o.id }, data: { ...(priority ? { priority } : {}), ...(dup ? { duplicateOfId: dup.id, duplicateCheck: "FLAGGED" } : {}) } })]
        : []),
      ...(dup ? [db.orderEvent.create({ data: { orderId: o.id, status: o.status, actor: "system", note: `Possible duplicate of ${dup.number} (same customer, similar items, placed ${Math.max(1, Math.round((o.createdAt.getTime() - dup.createdAt.getTime()) / 60_000))} min earlier). Check before confirming.` } })] : []),
      ...(priority ? [db.orderEvent.create({ data: { orderId: o.id, status: o.status, actor: "system", note: "Priority set to High (VIP customer)" } })] : []),
    ]);
  } catch (e) {
    await reportError(e, { where: "applyOrderRules" });
  }
}

/**
 * Checkout's "you just placed a similar order" warning: the customer's own most recent similar order
 * in the last 10 minutes, or null.
 */
export async function recentSimilarOrder(userId: string, shipPhone: string, shipPincode: string, lines: DupLine[], onlyIds?: string[]) {
  const now = new Date();
  const probe: DupOrder = { id: "", number: "", userId, shipPhone, shipPincode, status: "NEW", createdAt: now, lines };
  // onlyIds: a guest typed the number without proving it's theirs, so only orders this same browser placed count.
  const recent = (await recentSameBuyer({ userId, shipPhone, shipPincode, createdAt: now }, CHECKOUT_WARN_MS)).filter((o) => !onlyIds || onlyIds.includes(o.id));
  const hit = findDuplicate(probe, recent, CHECKOUT_WARN_MS);
  // Only the customer's own orders are named back to them.
  return hit && hit.userId === userId ? { number: hit.number, minutes: Math.max(1, Math.round((now.getTime() - hit.createdAt.getTime()) / 60_000)) } : null;
}

/** A COD order flagged as a possible duplicate must be checked by staff before it is confirmed in bulk (or by any automatic YES flow). */
export const heldAsDuplicate = (o: { duplicateCheck: string | null }) => o.duplicateCheck === "FLAGGED";

/** Tags on each of the given orders, for list views. */
export async function tagsByOrder(orderIds: string[]) {
  if (orderIds.length === 0) return new Map<string, { id: string; name: string; color: string }[]>();
  const links = await db.orderTagLink.findMany({
    where: { orderId: { in: orderIds } },
    select: { orderId: true, tag: { select: { id: true, name: true, color: true } } },
    orderBy: { createdAt: "asc" },
  });
  const m = new Map<string, { id: string; name: string; color: string }[]>();
  for (const l of links) m.set(l.orderId, [...(m.get(l.orderId) ?? []), l.tag]);
  return m;
}
