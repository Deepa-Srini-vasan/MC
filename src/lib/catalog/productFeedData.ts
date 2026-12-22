import { db } from "@/lib/core/db";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { feedItems, type FeedProduct } from "@/lib/catalog/productFeed";
import { siteUrl } from "@/lib/core/site";

/** Products for the shopping feed: on sale now (published, active), active packs, live stock. */
export async function loadFeedProducts(now = new Date()): Promise<FeedProduct[]> {
  const rows = await db.product.findMany({
    where: visibleProductWhere(now),
    orderBy: { createdAt: "asc" },
    include: {
      category: { select: { name: true, parent: { select: { name: true } } } },
      variants: {
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        include: { batches: { where: { qtyOnHand: { gt: 0 }, recalledAt: null, expiryDate: { gt: now } }, select: { qtyOnHand: true } } },
      },
    },
  });
  return rows.map((p) => ({
    id: p.id, slug: p.slug, name: p.name, shortDesc: p.shortDesc, description: p.description, category: p.category.parent ? `${p.category.parent.name} > ${p.category.name}` : p.category.name,
    imageUrl: p.imageUrl, milletType: p.milletType, isBestSeller: p.isBestSeller, isCombo: p.isCombo,
    variants: p.variants.map((v) => ({ id: v.id, sku: v.sku, label: v.label, mrpPaise: v.mrpPaise, pricePaise: v.pricePaise, weightGrams: v.weightGrams, stock: v.batches.reduce((s, b) => s + b.qtyOnHand, 0) })),
  }));
}

export async function googleFeed() {
  return feedItems(await loadFeedProducts(), siteUrl());
}
