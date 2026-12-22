import { unstable_cache } from "next/cache";
import { db } from "@/lib/core/db";
import { cardsByIds } from "@/lib/catalog/catalog";
import type { PublicCard } from "@/lib/content/cards";
import { coOccurrence, fallbackOrder, rankRecommendations, type RecSource } from "@/lib/catalog/recommendationRank";

/**
 * "Frequently bought together" (product page) and "goes well with your cart" suggestions.
 *
 * Co-purchases come from the last 180 days of orders that weren't cancelled (free gifts left out).
 * That and the staff picks (Admin → product → Goes well with) are worked out at most once an hour
 * and cached across requests (tag RECS_TAG; saving picks refreshes it). Each view then loads only
 * the few candidate cards, which applies visibility (visibleProductWhere), live packs, stock and
 * the visitor's language. Combos are never suggested.
 */

export const RECS_TAG = "recommendations";
const WINDOW_DAYS = 180;

type RecData = {
  co: Record<string, [string, number][]>;
  sold: Record<string, number>;
  products: Record<string, { c: string; b: boolean }>;
  picks: Record<string, string[]>;
  picksOnly: string[];
};

export const recData = unstable_cache(
  async (): Promise<RecData> => {
    const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
    const [items, products, pairings] = await Promise.all([
      db.orderItem.findMany({
        where: { isFreeGift: false, order: { createdAt: { gte: since }, status: { not: "CANCELLED" } } },
        select: { orderId: true, variant: { select: { productId: true } } },
      }),
      // Every non-combo product as a fallback candidate; visibility and stock are checked per view.
      db.product.findMany({ where: { isActive: true, isCombo: false }, select: { id: true, categoryId: true, isBestSeller: true, pairingsOnly: true } }),
      db.productPairing.findMany({ orderBy: [{ productId: "asc" }, { sort: "asc" }], select: { productId: true, pairedProductId: true } }),
    ]);
    const byOrder = new Map<string, Set<string>>();
    for (const i of items) {
      const s = byOrder.get(i.orderId) ?? new Set<string>();
      s.add(i.variant.productId);
      byOrder.set(i.orderId, s);
    }
    const sold: Record<string, number> = {};
    for (const s of byOrder.values()) for (const id of s) sold[id] = (sold[id] ?? 0) + 1;
    const picks: Record<string, string[]> = {};
    for (const p of pairings) (picks[p.productId] ??= []).push(p.pairedProductId);
    return {
      co: coOccurrence(byOrder.values()),
      sold,
      products: Object.fromEntries(products.map((p) => [p.id, { c: p.categoryId, b: p.isBestSeller }])),
      picks,
      picksOnly: products.filter((p) => p.pairingsOnly).map((p) => p.id),
    };
  },
  ["recommendations-v1"],
  { revalidate: 3600, tags: [RECS_TAG] },
);

export type RecCard = PublicCard & { source: RecSource };

/**
 * Up to `limit` suggestion cards for these products (visible, in stock, not combos, not in `exclude`).
 * Loads only the candidate cards, so it is cheap per view.
 */
export async function recommendFor(productIds: string[], { limit = 3, exclude = [] as string[] } = {}): Promise<RecCard[]> {
  if (!productIds.length || limit <= 0) return [];
  const data = await recData();
  const picksOnly = new Set(data.picksOnly);
  const cats = new Set(productIds.map((id) => data.products[id]?.c).filter((c): c is string => !!c));
  const fallback = fallbackOrder(data.products, data.sold, cats, 20);
  const input = { base: productIds, co: data.co, picks: data.picks, picksOnly, fallback, exclude };
  // First pass without eligibility, generously sized, to know which cards to load.
  const candidates = rankRecommendations({ ...input, limit: limit * 4 + 8 });
  if (!candidates.length) return [];
  const cards = await cardsByIds(candidates.map((c) => c.id));
  const eligible = new Set(cards.filter((c) => c.inStock && !c.isCombo).map((c) => c.id));
  const ranked = rankRecommendations({ ...input, eligible, limit });
  const byId = new Map(cards.map((c) => [c.id, c]));
  return ranked.map((r) => ({ ...byId.get(r.id)!, source: r.source }));
}

/** Admin insight: the products most often bought with this one (from the cached data, up to an hour old). */
export async function oftenBoughtWith(productId: string, limit = 5): Promise<{ id: string; name: string; orders: number }[]> {
  const top = ((await recData()).co[productId] ?? []).slice(0, limit);
  if (!top.length) return [];
  const names = new Map((await db.product.findMany({ where: { id: { in: top.map(([id]) => id) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  return top.filter(([id]) => names.has(id)).map(([id, orders]) => ({ id, name: names.get(id)!, orders }));
}
