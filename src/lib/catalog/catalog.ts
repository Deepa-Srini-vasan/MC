import { Prisma } from "@prisma/client";
import { attributeFilterWhere } from "@/lib/catalog/attributes";
import { db, isMysql, ci } from "@/lib/core/db";
import type { PublicCard } from "@/lib/content/cards";
import { didYouMean, expandQuery } from "@/lib/catalog/milletSynonyms";
import { offerBadgesFor } from "@/lib/marketing/offers";
import { LOW_STOCK_MAX, withProof } from "@/lib/catalog/socialProof";
import { localizeProducts, translatedProductIds } from "@/lib/core/translate";
import { activeOffers, badgeFor } from "@/lib/marketing/offers";

export const TAG_LABELS: Record<string, string> = {
  vegan: "Vegan",
  "no-maida": "No maida",
  "no-palm-oil": "No palm oil",
  "high-fibre": "High fibre",
  kids: "Kids (3–12 years)",
  "no-added-sugar": "No added sugar",
  "gluten-free": "Gluten free",
  // Age groups (QA-076): who a product is meant for, set by staff from the label. Shown as their own filter.
  "age-toddlers": "Toddlers (1–3 years)",
  "age-teens": "Teens",
  "age-adults": "Adults",
  "age-seniors": "Seniors (60+)",
};

/** Tags shown under "Age group" instead of "Diet" (pick one). "kids" stays as the 3–12 years choice. */
export const AGE_TAGS = ["age-toddlers", "kids", "age-teens", "age-adults", "age-seniors"];
export const isAgeTag = (t: string) => AGE_TAGS.includes(t);

/**
 * Storefront visibility: switched on, past its "go live" time and before its "hide on" time.
 * Every customer-facing product query goes through this (lists, search, product page, cart pricing, sitemap…).
 * It's time-based, so a scheduled product appears/disappears on its own without a cron job.
 */
/** A category shown on the store: switched on, and so is its main category. */
export const liveCategoryWhere: Prisma.CategoryWhereInput = { isActive: true, OR: [{ parentId: null }, { parent: { isActive: true } }] };

/** Same rule as liveCategoryWhere, for a category already loaded (with its parent's flag when it has one). */
export function isCategoryLive(c: { isActive: boolean; parent?: { isActive: boolean } | null }) {
  return c.isActive && (c.parent ? c.parent.isActive : true);
}

export function visibleProductWhere(now = new Date()): Prisma.ProductWhereInput {
  return {
    isActive: true,
    // A switched-off category hides its products, and a switched-off main category its sub-categories' too.
    category: liveCategoryWhere,
    AND: [
      { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
      { OR: [{ unpublishAt: null }, { unpublishAt: { gt: now } }] },
    ],
  };
}

/** Same rule as visibleProductWhere, for a product already loaded. */
export function isProductVisible(p: { isActive: boolean; publishAt: Date | null; unpublishAt: Date | null; category?: { isActive: boolean; parent?: { isActive: boolean } | null } }, now = new Date()) {
  return p.isActive && (!p.publishAt || p.publishAt <= now) && (!p.unpublishAt || p.unpublishAt > now) && (!p.category || isCategoryLive(p.category));
}

/** Schedule state for admin screens. */
export function scheduleState(p: { isActive: boolean; publishAt: Date | null; unpublishAt: Date | null }, now = new Date()) {
  if (!p.isActive) return "hidden" as const;
  if (p.publishAt && p.publishAt > now) return "scheduled" as const;
  if (p.unpublishAt && p.unpublishAt <= now) return "ended" as const;
  return "live" as const;
}

/** A batch that can be sold: on hand, not expired, not recalled. */
const sellableBatch = (now = new Date()) => ({ qtyOnHand: { gt: 0 }, expiryDate: { gt: now }, recalledAt: null });

const cardInclude = {
  variants: {
    where: { isActive: true },
    orderBy: { sortOrder: "asc" as const },
    include: { batches: { where: { qtyOnHand: { gt: 0 }, recalledAt: null }, select: { qtyOnHand: true, expiryDate: true } } },
  },
  reviews: { where: { approved: true }, select: { rating: true } },
} satisfies Prisma.ProductInclude;

export type CardProduct = Prisma.ProductGetPayload<{ include: typeof cardInclude }>;

export function stockOf(v: CardProduct["variants"][number]) {
  const now = new Date();
  return v.batches.filter((b) => b.expiryDate > now).reduce((s, b) => s + b.qtyOnHand, 0);
}

export function ratingOf(p: { reviews: { rating: number }[] }) {
  if (!p.reviews.length) return null;
  return { avg: p.reviews.reduce((s, r) => s + r.rating, 0) / p.reviews.length, count: p.reviews.length };
}

/** Browser-safe card data for a product (first in-stock pack, else the first pack). */
export function toCard(p: CardProduct): PublicCard | null {
  const v = p.variants.find((x) => stockOf(x) > 0) ?? p.variants[0];
  if (!v) return null;
  const stock = stockOf(v);
  return {
    id: p.id, slug: p.slug, name: p.name, imageColor: p.imageColor, imageUrl: p.imageUrl, milletType: p.milletType, isCombo: p.isCombo,
    variant: { id: v.id, label: v.label, pricePaise: v.pricePaise, mrpPaise: v.mrpPaise, netGrams: v.netGrams },
    shortDesc: p.shortDesc,
    sizes: p.variants.map((x) => ({ id: x.id, label: x.label, pricePaise: x.pricePaise, mrpPaise: x.mrpPaise, netGrams: x.netGrams, inStock: stockOf(x) > 0 })),
    inStock: stock > 0,
    rating: ratingOf(p),
    // Raw low-stock number; withProof() (socialProof.ts) adds 30-day sales and drops both when switched off.
    proof: stock > 0 && stock <= LOW_STOCK_MAX ? { left: stock } : null,
  };
}

/** Cards for live products, in the order of the ids given. */
export async function cardsByIds(ids: string[]) {
  if (!ids.length) return [];
  const rows = await db.product.findMany({ where: { id: { in: ids }, ...visibleProductWhere() }, include: cardInclude });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const badges = await offerBadgesFor(rows.map((r) => r.id));
  // Tamil / Hindi names (Admin → Translations), English otherwise.
  return localizeProducts(await withProof(ids.map((id) => byId.get(id)).map((p) => (p ? toCard(p) : null)).filter((c): c is PublicCard => !!c).map((c) => ({ ...c, offer: badges.get(c.id) ?? null }))));
}

/** Price bands on the lowest live pack price (min inclusive, max exclusive), in paise. */
export const PRICE_BANDS: Record<string, { label: string; min: number; max?: number }> = {
  u150: { label: "Under ₹150", min: 0, max: 15000 },
  "150-300": { label: "₹150–300", min: 15000, max: 30000 },
  "300-500": { label: "₹300–500", min: 30000, max: 50000 },
  o500: { label: "₹500 & over", min: 50000 },
};

/** Pack size bands on net weight (grams, inclusive). */
export const PACK_BANDS: Record<string, { label: string; min: number; max?: number }> = {
  small: { label: "Up to 250 g", min: 0, max: 250 },
  medium: { label: "251–600 g", min: 251, max: 600 },
  large: { label: "Over 600 g", min: 601 },
};

export const SORTS = [
  { v: "", l: "Most popular" },
  { v: "newest", l: "Newest" },
  { v: "price-asc", l: "Price: low to high" },
  { v: "price-desc", l: "Price: high to low" },
  { v: "discount", l: "Biggest discount" },
  { v: "rating", l: "Top rated" },
];

export type ListFilters = {
  category?: string;
  q?: string;
  millet?: string;
  /** One tag or several (comma separated); a product must have all of them. */
  tag?: string | string[];
  combo?: boolean;
  /** Only products with a live automatic offer (Admin → Offers). */
  offer?: boolean;
  sort?: string;
  bestSellers?: boolean;
  price?: string;
  /** Minimum average rating, e.g. 4. */
  rating?: number;
  inStock?: boolean;
  pack?: string;
  /** Custom attribute filters { key: code } (src/lib/catalog/attributes.ts). */
  attrs?: Record<string, string>;
};

export const parseTags = (t?: string | string[]) =>
  [...new Set((Array.isArray(t) ? t : (t ?? "").split(",")).map((x) => x.trim()).filter((x) => /^[a-z0-9-]{1,30}$/.test(x)))];

/** Matches one tag in the comma-separated tags column exactly (so "kids" never matches "kids-pack"). */
const tagWhere = (t: string): Prisma.ProductWhereInput => ({
  OR: [{ tags: t }, { tags: { startsWith: `${t},` } }, { tags: { endsWith: `,${t}` } }, { tags: { contains: `,${t},` } }],
});

export async function listProducts(f: ListFilters) {
  const and: Prisma.ProductWhereInput[] = [visibleProductWhere()];
  // A main category also lists its sub-categories' products.
  if (f.category && f.category !== "all") and.push({ OR: [{ category: { slug: f.category } }, { category: { parent: { slug: f.category } } }] });
  if (f.millet) and.push({ milletType: f.millet });
  for (const t of parseTags(f.tag)) and.push(tagWhere(t));
  if (f.combo) and.push({ isCombo: true });
  if (f.bestSellers) and.push({ isBestSeller: true });
  if (f.inStock) and.push({ variants: { some: { isActive: true, batches: { some: sellableBatch() } } } });
  const pack = f.pack ? PACK_BANDS[f.pack] : undefined;
  if (pack) and.push({ variants: { some: { isActive: true, netGrams: { gte: pack.min, ...(pack.max ? { lte: pack.max } : {}) } } } });
  if (f.attrs && Object.keys(f.attrs).length) and.push(...(await attributeFilterWhere(f.attrs)));

  const band = f.price ? PRICE_BANDS[f.price] : undefined;
  const [priceIds, ratedIds] = await Promise.all([
    band
      ? db.variant.groupBy({
          by: ["productId"],
          where: { isActive: true },
          _min: { pricePaise: true },
          having: { pricePaise: { _min: { gte: band.min, ...(band.max ? { lt: band.max } : {}) } } },
        }).then((rows) => rows.map((r) => r.productId))
      : null,
    f.rating
      ? db.review.groupBy({
          by: ["productId"],
          where: { approved: true },
          _avg: { rating: true },
          having: { rating: { _avg: { gte: f.rating } } },
        }).then((rows) => rows.map((r) => r.productId))
      : null,
  ]);
  if (priceIds) and.push({ id: { in: priceIds } });
  if (ratedIds) and.push({ id: { in: ratedIds } });

  if (f.q) {
    const terms = expandQuery(f.q);
    // In Tamil / Hindi, translated names and descriptions match too.
    const trIds = await translatedProductIds([f.q, ...terms]);
    and.push({
      OR: [
        ...terms.flatMap((term) => [
          { name: ci(term) },
          { shortDesc: ci(term) },
          { milletType: ci(term) },
          { tags: ci(term) },
        ]),
        ...(trIds.length ? [{ id: { in: trIds } }] : []),
      ],
    });
  }
  let products = await db.product.findMany({ where: { AND: and }, include: cardInclude, orderBy: { createdAt: "asc" } });
  if (f.offer) {
    const offers = await activeOffers();
    products = offers.length ? products.filter((p) => badgeFor(offers, { productId: p.id, categoryId: p.categoryId, variantIds: p.variants.map((v) => v.id) })) : [];
  }
  const minPrice = (p: CardProduct) => (p.variants.length ? Math.min(...p.variants.map((v) => v.pricePaise)) : Infinity);
  switch (f.sort) {
    case "price-asc": products.sort((a, b) => minPrice(a) - minPrice(b)); break;
    case "price-desc": products.sort((a, b) => minPrice(b) - minPrice(a)); break;
    case "discount": products.sort((a, b) => maxDiscountPct(b.variants) - maxDiscountPct(a.variants) || minPrice(a) - minPrice(b)); break;
    case "newest": products.sort((a, b) => +b.createdAt - +a.createdAt); break;
    case "rating": {
      const r = new Map(products.map((p) => [p.id, ratingOf(p)]));
      products.sort((a, b) => (r.get(b.id)?.avg ?? 0) - (r.get(a.id)?.avg ?? 0) || (r.get(b.id)?.count ?? 0) - (r.get(a.id)?.count ?? 0));
      break;
    }
    default: {
      // Popular: staff-picked best sellers first, then by units ordered (cancelled / unpaid orders don't count).
      const sold = await unitsSold(products.map((p) => p.id));
      products.sort((a, b) => Number(b.isBestSeller) - Number(a.isBestSeller) || (sold.get(b.id) ?? 0) - (sold.get(a.id) ?? 0));
    }
  }
  // Tamil / Hindi names and descriptions where staff have translated them.
  return localizeProducts(products);
}

/** Best % off MRP across a product's packs (0 when none is discounted). */
export function maxDiscountPct(variants: { pricePaise: number; mrpPaise: number }[]) {
  return variants.reduce((m, v) => (v.mrpPaise > v.pricePaise ? Math.max(m, (v.mrpPaise - v.pricePaise) / v.mrpPaise) : m), 0);
}

async function unitsSold(productIds: string[]) {
  if (!productIds.length) return new Map<string, number>();
  // Names are quoted with backticks on MySQL and double quotes elsewhere.
  const n = (name: string) => Prisma.raw(isMysql ? `\`${name}\`` : `"${name}"`);
  const rows = await db.$queryRaw<{ productId: string; units: bigint | number }[]>`
    SELECT v.${n("productId")} AS ${n("productId")}, SUM(oi.${n("qty")}) AS ${n("units")}
    FROM ${n("OrderItem")} oi
    JOIN ${n("Variant")} v ON v.${n("id")} = oi.${n("variantId")}
    JOIN ${n("Order")} o ON o.${n("id")} = oi.${n("orderId")}
    WHERE o.${n("status")} NOT IN ('CANCELLED', 'PENDING_PAYMENT') AND v.${n("productId")} IN (${Prisma.join(productIds)})
    GROUP BY v.${n("productId")}`;
  return new Map(rows.map((r) => [r.productId, Number(r.units)]));
}

/** Filter options from what's actually on sale. */
export async function catalogFacets() {
  const rows = await db.product.findMany({ where: visibleProductWhere(), select: { milletType: true, tags: true } });
  const millets = [...new Set(rows.map((r) => r.milletType).filter((m): m is string => !!m))].sort();
  const inUse = new Set(rows.flatMap((r) => r.tags.split(",").map((t) => t.trim()).filter(Boolean)));
  const known = Object.keys(TAG_LABELS).filter((t) => inUse.has(t));
  const tags = [...known, ...[...inUse].filter((t) => !TAG_LABELS[t]).sort()];
  return { millets, tags };
}

export async function milletTypes() {
  return (await catalogFacets()).millets;
}

/** "Did you mean": a corrected query when a search finds nothing. */
export async function suggestSearch(q: string) {
  const rows = await db.product.findMany({ where: visibleProductWhere(), select: { name: true, milletType: true } });
  return didYouMean(q, rows.flatMap((r) => [r.name, r.milletType ?? ""]));
}

export const productInclude = {
  category: true,
  ...cardInclude,
  reviews: {
    where: { approved: true },
    orderBy: { createdAt: "desc" as const },
    include: { user: { select: { name: true } }, photos: { select: { fileName: true } } },
  },
} satisfies Prisma.ProductInclude;
