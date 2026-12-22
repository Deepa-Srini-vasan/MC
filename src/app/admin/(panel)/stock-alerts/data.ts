import { db } from "@/lib/core/db";

export type DemandRow = {
  variantId: string; productName: string; slug: string; label: string; sku: string; isActive: boolean;
  waiting: number; oldest: Date; stock: number;
};

/** Waiting back-in-stock requests per pack, most wanted first. */
export async function stockAlertDemand(): Promise<DemandRow[]> {
  const groups = await db.stockAlert.groupBy({ by: ["variantId"], where: { notifiedAt: null }, _count: { _all: true }, _min: { createdAt: true } });
  if (!groups.length) return [];
  const now = new Date();
  const variants = await db.variant.findMany({
    where: { id: { in: groups.map((g) => g.variantId) } },
    select: {
      id: true, label: true, sku: true, isActive: true,
      product: { select: { name: true, slug: true, isActive: true } },
      batches: { where: { expiryDate: { gt: now }, recalledAt: null }, select: { qtyOnHand: true } },
    },
  });
  const byId = new Map(variants.map((v) => [v.id, v]));
  return groups
    .map((g) => {
      const v = byId.get(g.variantId);
      if (!v) return null;
      return {
        variantId: v.id, productName: v.product.name, slug: v.product.slug, label: v.label, sku: v.sku,
        isActive: v.isActive && v.product.isActive,
        waiting: g._count._all, oldest: g._min.createdAt ?? now,
        stock: v.batches.reduce((s, b) => s + b.qtyOnHand, 0),
      };
    })
    .filter((r): r is DemandRow => !!r)
    .sort((a, b) => b.waiting - a.waiting || +a.oldest - +b.oldest);
}

/** Phone shown to staff with the middle hidden: 98•••••210. */
export const maskPhone = (p: string) => (p.length >= 6 ? `${p.slice(0, 2)}•••••${p.slice(-3)}` : "•••");
