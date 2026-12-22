import type { Prisma } from "@prisma/client";
import { db, ci } from "@/lib/core/db";
import { VALID_PHONE, type Segment } from "@/lib/marketing/segmentRules";

export * from "@/lib/marketing/segmentRules";

/**
 * Customer segments for broadcasts. A segment is a list of rules that must ALL match (AND).
 * Stored as JSON on Campaign.segment.
 *
 * Every segment, whatever its rules, always leaves out: staff accounts, blocked customers, deleted accounts,
 * customers who opted out of marketing, and anyone without a valid 10-digit Indian mobile.
 * Business (B2B) buyers are left out unless `includeB2B` is set.
 */

/** Orders that count for segments and conversions: placed and not cancelled, unpaid, returned to origin or refunded. */
export const SEGMENT_ORDER_STATUSES = ["CONFIRMED", "PACKED", "SHIPPED", "DELIVERED", "RETURN_REQUESTED"];
export const COUNTED: Prisma.OrderWhereInput = { status: { in: SEGMENT_ORDER_STATUSES } };

const daysAgo = (n: number, now: Date) => new Date(now.getTime() - n * 86_400_000);

function productWhere(r: { productIds: string[]; categoryIds: string[]; keywords: string[] }): Prisma.OrderItemWhereInput | null {
  const or: Prisma.OrderItemWhereInput[] = [];
  if (r.productIds.length) or.push({ variant: { productId: { in: r.productIds } } });
  if (r.categoryIds.length) or.push({ variant: { product: { OR: [{ categoryId: { in: r.categoryIds } }, { category: { parentId: { in: r.categoryIds } } }] } } });
  for (const k of r.keywords) {
    or.push({ productName: ci(k) });
    or.push({ variant: { product: { milletType: ci(k) } } });
  }
  return or.length ? { isFreeGift: false, OR: or } : null;
}

/** Month (1–12) of a birthday stored at 00:00 IST. */
const istMonth = (d: Date) => new Date(d.getTime() + 330 * 60_000).getUTCMonth() + 1;

/** Everything that can be expressed as a database filter. */
function buildWhere(seg: Segment, now: Date): Prisma.UserWhereInput {
  const and: Prisma.UserWhereInput[] = [
    { role: "CUSTOMER", blocked: false, marketingOptOut: false, deletedAt: null },
  ];
  if (!seg.includeB2B) and.push({ business: { is: null } }, { membership: { is: null } }, { orders: { none: { channel: "B2B" } } });
  for (const r of seg.rules) {
    switch (r.type) {
      case "tier":
        and.push({ loyaltyTier: { in: r.tiers } });
        break;
      case "neverOrdered":
        and.push({ orders: { none: COUNTED } });
        break;
      case "bought":
      case "notBought": {
        const items = productWhere(r);
        if (!items) break;
        const orderWhere: Prisma.OrderWhereInput = { ...COUNTED, items: { some: items }, ...(r.withinDays ? { createdAt: { gte: daysAgo(r.withinDays, now) } } : {}) };
        and.push(r.type === "bought" ? { orders: { some: orderWhere } } : { orders: { none: orderWhere } });
        break;
      }
      case "location": {
        const or: Prisma.UserWhereInput[] = [];
        for (const p of r.pincodePrefixes) {
          or.push({ addresses: { some: { pincode: { startsWith: p } } } }, { orders: { some: { shipPincode: { startsWith: p } } } });
        }
        for (const s of r.states) {
          or.push({ addresses: { some: { state: s } } }, { orders: { some: { shipState: s } } });
        }
        if (or.length) and.push({ OR: or });
        break;
      }
      case "diet":
        and.push({ OR: r.prefs.map((p) => ({ dietPrefs: { contains: p } })) });
        break;
      case "kids":
        and.push({ OR: r.ages.map((a) => ({ kidsAges: { contains: a } })) });
        break;
      case "language":
        and.push({ language: { in: r.languages } });
        break;
      case "birthdayMonth":
        and.push({ birthday: { not: null } });
        break;
      case "subscribed":
        and.push(r.value ? { subscriptions: { some: { status: { in: ["ACTIVE", "PAYMENT_ISSUE"] } } } } : { subscriptions: { none: { status: { in: ["ACTIVE", "PAYMENT_ISSUE"] } } } });
        break;
      default:
        break; // orders / lastOrder / spend are handled with a grouped query below
    }
  }
  return { AND: and };
}

type OrderStat = { count: number; spend: number; last: Date | null };

/**
 * Ids of everyone in the segment, oldest sign-ups first (stable for paging).
 * Simple rules run in the database; order count, spend and last-order rules use one grouped
 * query over counted orders; phone validity and birthday month are checked in code on a
 * lightweight id/phone list.
 */
export async function segmentUserIds(seg: Segment, now = new Date()): Promise<string[]> {
  const users = await db.user.findMany({
    where: buildWhere(seg, now),
    select: { id: true, phone: true, birthday: true, dietPrefs: true, kidsAges: true },
    orderBy: { createdAt: "asc" },
  });
  let rows = users.filter((u) => VALID_PHONE.test(u.phone));

  for (const r of seg.rules) {
    if (r.type === "birthdayMonth") {
      const m = r.month === 0 ? istMonth(now) : r.month;
      rows = rows.filter((u) => u.birthday && istMonth(u.birthday) === m);
    }
    // Exact match on the comma-separated keys (the database filter is a broad "contains")
    if (r.type === "diet") rows = rows.filter((u) => u.dietPrefs.split(",").some((k) => r.prefs.includes(k)));
    if (r.type === "kids") rows = rows.filter((u) => u.kidsAges.split(",").some((k) => r.ages.includes(k)));
  }

  const statRules = seg.rules.filter((r) => r.type === "orders" || r.type === "lastOrder" || r.type === "spend");
  if (statRules.length && rows.length) {
    const groups = await db.order.groupBy({ by: ["userId"], where: COUNTED, _count: { _all: true }, _sum: { totalPaise: true }, _max: { createdAt: true } });
    const stat = new Map<string, OrderStat>(groups.map((g) => [g.userId, { count: g._count._all, spend: g._sum.totalPaise ?? 0, last: g._max.createdAt }]));
    const none: OrderStat = { count: 0, spend: 0, last: null };
    rows = rows.filter((u) => {
      const s = stat.get(u.id) ?? none;
      return statRules.every((r) => {
        if (r.type === "orders") return (r.min == null || s.count >= r.min) && (r.max == null || s.count <= r.max);
        if (r.type === "spend") return (r.minPaise == null || s.spend >= r.minPaise) && (r.maxPaise == null || s.spend <= r.maxPaise);
        if (r.type === "lastOrder") {
          if (!s.last) return false;
          if (r.olderThanDays && s.last >= daysAgo(r.olderThanDays, now)) return false;
          if (r.withinDays && s.last < daysAgo(r.withinDays, now)) return false;
          return true;
        }
        return true;
      });
    });
  }
  return rows.map((u) => u.id);
}

export async function countSegment(seg: Segment, now = new Date()) {
  return (await segmentUserIds(seg, now)).length;
}

export async function listSegment(seg: Segment, { limit = 50, offset = 0 }: { limit?: number; offset?: number } = {}, now = new Date()) {
  const all = await segmentUserIds(seg, now);
  const page = all.slice(offset, offset + limit);
  const users = await db.user.findMany({
    where: { id: { in: page } },
    select: { id: true, name: true, phone: true, loyaltyTier: true, language: true },
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  return { total: all.length, users: page.map((id) => byId.get(id)!).filter(Boolean) };
}

