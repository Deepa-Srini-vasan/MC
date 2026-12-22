import type { Prisma } from "@prisma/client";
import { db, ci } from "@/lib/core/db";

/** Customer list filters, shared by the Customers page and its CSV export. */
export const CUSTOMER_FILTERS = {
  all: "All",
  repeat: "Repeat buyers",
  none: "No orders yet",
  blocked: "Blocked",
  optout: "Opted out of marketing",
  deleted: "Deleted accounts",
} as const;
export const CUSTOMER_SORTS = { newest: "Newest first", ltv: "Lifetime value", orders: "Most orders" } as const;
export type CustomerFilter = keyof typeof CUSTOMER_FILTERS;
export type CustomerSort = keyof typeof CUSTOMER_SORTS;

/** Orders that count towards customer stats: anything not cancelled or still unpaid. */
export const COUNTED_ORDER: Prisma.OrderWhereInput = { status: { notIn: ["CANCELLED", "PENDING_PAYMENT"] } };

export type CustomerQuery = { q?: string; filter?: string; sort?: string };

export function readCustomerQuery(sp: Record<string, string | undefined>) {
  const filter = (sp.filter && sp.filter in CUSTOMER_FILTERS ? sp.filter : "all") as CustomerFilter;
  const sort = (sp.sort && sp.sort in CUSTOMER_SORTS ? sp.sort : "newest") as CustomerSort;
  const q = (sp.q ?? "").trim().slice(0, 80);
  return { q, filter, sort };
}

/** Every customer matching the filters, with order stats, in the chosen order. */
export async function findCustomers({ q, filter, sort }: { q: string; filter: CustomerFilter; sort: CustomerSort }) {
  // Deleted (anonymised) accounts only show under their own filter, never in exports of live customers.
  const where: Prisma.UserWhereInput = { role: "CUSTOMER", deletedAt: filter === "deleted" ? { not: null } : null };
  if (q) where.OR = [{ phone: { contains: q.replace(/\s/g, "") } }, { name: ci(q) }, { email: ci(q) }];
  if (filter === "blocked") where.blocked = true;
  if (filter === "optout") where.marketingOptOut = true;

  const users = await db.user.findMany({
    where,
    orderBy: { createdAt: "desc" },
    select: {
      id: true, name: true, phone: true, email: true, createdAt: true, blocked: true, blockedReason: true,
      marketingOptOut: true, referralCode: true, language: true, dietPrefs: true, loyaltyTier: true, deletedAt: true,
    },
  });
  const ids = users.map((u) => u.id);
  const [stats, pts] = await Promise.all([
    db.order.groupBy({ by: ["userId"], where: { ...COUNTED_ORDER, userId: { in: ids } }, _sum: { totalPaise: true }, _count: { _all: true }, _max: { createdAt: true } }),
    db.loyaltyEntry.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _sum: { points: true } }),
  ]);
  const statOf = new Map(stats.map((s) => [s.userId, s]));
  const ptsOf = new Map(pts.map((p) => [p.userId, Math.max(0, p._sum.points ?? 0)]));

  let rows = users.map((u) => {
    const s = statOf.get(u.id);
    return { ...u, orders: s?._count._all ?? 0, ltvPaise: s?._sum.totalPaise ?? 0, lastOrderAt: s?._max.createdAt ?? null, points: ptsOf.get(u.id) ?? 0 };
  });
  if (filter === "repeat") rows = rows.filter((r) => r.orders > 1);
  if (filter === "none") rows = rows.filter((r) => r.orders === 0);
  if (sort === "ltv") rows.sort((a, b) => b.ltvPaise - a.ltvPaise || +b.createdAt - +a.createdAt);
  if (sort === "orders") rows.sort((a, b) => b.orders - a.orders || b.ltvPaise - a.ltvPaise);
  return rows;
}
