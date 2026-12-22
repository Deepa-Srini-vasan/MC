import { withProof } from "@/lib/catalog/socialProof";
import type { HomeSection } from "@prisma/client";
import { db } from "@/lib/core/db";
import { expandCategoryList } from "@/lib/catalog/categories";
import { localizeArticles, localizeCategories } from "@/lib/core/translate";
import { listProducts, toCard, cardsByIds, liveCategoryWhere, visibleProductWhere, type CardProduct } from "@/lib/catalog/catalog";
import { activeOffers, badgeFor, isLive, ids as splitIds } from "@/lib/marketing/offers";
import type { PublicCard } from "@/lib/content/cards";
import {
  isSectionType, parseConfig, sectionState,
  type HomeSectionOf, type SectionState, type ProductsConfig, type CategoriesConfig, type FlashSaleConfig,
  type TestimonialsConfig, type RecipesConfig,
} from "@/lib/content/homeSectionTypes";

export * from "@/lib/content/homeSectionTypes";

/**
 * Home page builder (Admin → Home page builder). Each HomeSection row is one block below the hero.
 * Settings are JSON in `config`, validated with the zod schemas in homeSectionTypes.ts; rows with
 * broken settings are skipped (and logged) rather than breaking the home page.
 */

/** Parses a stored row. Null when the type is unknown or the settings don't validate. */
export function parseSection(row: HomeSection): HomeSectionOf | null {
  if (!isSectionType(row.type)) return null;
  let raw: unknown = {};
  try {
    raw = JSON.parse(row.config || "{}");
  } catch {
    raw = {};
  }
  const r = parseConfig(row.type, raw);
  if (!r.ok) {
    console.warn(`home section ${row.id} (${row.type}) has invalid settings: ${r.error}`);
    return null;
  }
  return { id: row.id, type: row.type, title: row.title, config: r.config, isActive: row.isActive, startsAt: row.startsAt, endsAt: row.endsAt, sortOrder: row.sortOrder } as HomeSectionOf;
}

/** Sections customers see right now (switched on and inside their schedule), in order. `pageId` null = home page. */
export async function activeHomeSections(now = new Date(), pageId: string | null = null) {
  const rows = await db.homeSection.findMany({
    where: {
      pageId,
      isActive: true,
      AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(parseSection).filter((s): s is HomeSectionOf => !!s);
}

/** Every section (staff preview): each tagged with its schedule state. */
export async function allHomeSections(now = new Date(), pageId: string | null = null) {
  const rows = await db.homeSection.findMany({ where: { pageId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  return rows
    .map((r) => {
      const s = parseSection(r);
      return s ? { ...s, state: sectionState(s, now) } : null;
    })
    .filter((s): s is HomeSectionOf & { state: SectionState } => !!s);
}

export const countHomeSections = (pageId: string | null = null) => db.homeSection.count({ where: { pageId } });

/* ---------------- Data each section needs ---------------- */

export type CategoryTile = { id: string; slug: string; name: string; image: { name: string; color: string; url: string | null } | null };
export type Quote = { quote: string; name: string; place: string; rating?: number; product?: { name: string; slug: string } };
export type RecipeCard = { slug: string; title: string; excerpt: string | null; coverImage: string | null; kind: string; minutes: number | null };
export type FlashSaleData = { label: string; endsAt: string; cards: PublicCard[]; link: string };

/** Card data with the live offer ribbon (same as ProductCard does). */
async function toCards(products: CardProduct[], limit: number): Promise<PublicCard[]> {
  const offers = await activeOffers();
  return withProof(products
    .slice(0, limit)
    .map((p): PublicCard | null => {
      const c = toCard(p);
      return c ? { ...c, offer: badgeFor(offers, { productId: p.id, categoryId: p.categoryId, variantIds: p.variants.map((v) => v.id) }) } : null;
    })
    .filter((c): c is PublicCard => !!c));
}

export async function productsFor(c: ProductsConfig): Promise<PublicCard[]> {
  switch (c.source) {
    case "bestsellers": return toCards(await listProducts({ bestSellers: true }), c.limit);
    case "newest": return toCards(await listProducts({ sort: "newest" }), c.limit);
    case "combos": return toCards(await listProducts({ combo: true }), c.limit);
    case "category": {
      const cat = c.categoryId ? await db.category.findUnique({ where: { id: c.categoryId }, select: { slug: true } }) : null;
      return cat ? toCards(await listProducts({ category: cat.slug }), c.limit) : [];
    }
    case "picked": return (await cardsByIds(c.productIds)).slice(0, c.limit);
    case "offer": {
      const offers = await activeOffers();
      if (!offers.length) return [];
      const all = await listProducts({});
      const onOffer = all.filter((p) => badgeFor(offers, { productId: p.id, categoryId: p.categoryId, variantIds: p.variants.map((v) => v.id) }));
      return toCards(onOffer, c.limit);
    }
  }
}

export async function categoriesFor(c: CategoriesConfig): Promise<CategoryTile[]> {
  const rows = await localizeCategories(await db.category.findMany({
    where: { AND: [c.categoryIds.length ? { id: { in: c.categoryIds } } : { parentId: null }, liveCategoryWhere] }, // "all" = the main categories; switched-off ones never show
    orderBy: { sortOrder: "asc" },
    include: c.showImages ? { products: { where: visibleProductWhere(), take: 1, orderBy: { createdAt: "asc" }, select: { name: true, imageColor: true, imageUrl: true } } } : undefined,
  }));
  const order = c.categoryIds.length ? c.categoryIds : rows.map((r) => r.id);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return order
    .map((id) => byId.get(id))
    .filter((r): r is NonNullable<typeof r> => !!r)
    .map((r) => {
      const p = "products" in r ? (r.products as { name: string; imageColor: string; imageUrl: string | null }[])[0] : undefined;
      return { id: r.id, slug: r.slug, name: r.name, image: c.showImages ? { name: r.name, color: p?.imageColor ?? "#5b8c32", url: p?.imageUrl ?? null } : null };
    });
}

/** The flash sale's offer and products, or null when the offer isn't live (so the section hides). */
export async function flashSaleFor(c: FlashSaleConfig, now = new Date()): Promise<FlashSaleData | null> {
  if (!c.offerId) return null;
  const o = await db.offer.findUnique({ where: { id: c.offerId } });
  if (!o || !o.showCountdown || !o.endsAt || !isLive(o, now)) return null;
  const targets = splitIds(o.appliesTo === "CATEGORY" ? await expandCategoryList(o.targetIds) : o.targetIds);
  let products: CardProduct[];
  if (o.appliesTo === "ALL") products = await listProducts({ bestSellers: true });
  else {
    const all = await listProducts({});
    if (o.appliesTo === "CATEGORY") products = all.filter((p) => targets.includes(p.categoryId));
    else if (o.appliesTo === "PRODUCT") products = all.filter((p) => targets.includes(p.id));
    else products = all.filter((p) => p.variants.some((v) => targets.includes(v.id)));
  }
  const cards = await toCards(products, c.limit);
  const link = o.appliesTo === "CATEGORY" && targets.length === 1
    ? `/c/${(await db.category.findUnique({ where: { id: targets[0] }, select: { slug: true } }))?.slug ?? "all"}`
    : "/c/all";
  return { label: o.label, endsAt: o.endsAt.toISOString(), cards, link };
}

/** First name only: reviews are public, full names aren't needed. */
const firstName = (n: string | null | undefined) => (n ?? "").trim().split(/\s+/)[0] || "A happy parent";

export async function quotesFor(c: TestimonialsConfig): Promise<Quote[]> {
  if (c.source === "manual") return c.quotes.slice(0, c.limit).map((q) => ({ quote: q.quote, name: q.name || "A happy parent", place: q.place }));
  const rows = await db.review.findMany({
    where: { approved: true, rating: { gte: 4 }, product: visibleProductWhere() },
    orderBy: [{ rating: "desc" }, { createdAt: "desc" }],
    take: 60,
    select: { body: true, rating: true, user: { select: { name: true } }, product: { select: { name: true, slug: true } } },
  });
  return rows
    .filter((r) => r.body.trim().length >= 20)
    .slice(0, c.limit)
    .map((r) => ({ quote: r.body.trim().slice(0, 320), name: firstName(r.user.name), place: "", rating: r.rating, product: r.product }));
}

export async function recipesFor(c: RecipesConfig, now = new Date()): Promise<RecipeCard[]> {
  const rows = await localizeArticles(await db.article.findMany({
    where: { status: "PUBLISHED", publishedAt: { lte: now }, ...(c.kind === "ALL" ? {} : { kind: c.kind }) },
    orderBy: { publishedAt: "desc" },
    take: c.limit,
    select: { id: true, slug: true, title: true, excerpt: true, coverImage: true, kind: true, prepMinutes: true, cookMinutes: true },
  }));
  return rows.map((r) => ({
    slug: r.slug, title: r.title, excerpt: r.excerpt, kind: r.kind,
    coverImage: r.coverImage && /^(\/|https:\/\/)/.test(r.coverImage) && !r.coverImage.startsWith("//") ? r.coverImage : null,
    minutes: r.prepMinutes != null || r.cookMinutes != null ? (r.prepMinutes ?? 0) + (r.cookMinutes ?? 0) : null,
  }));
}

/** Offers a flash sale section can use (staff picker): countdown switched on and an end date set. */
export async function countdownOffers() {
  const now = new Date();
  const rows = await db.offer.findMany({ where: { showCountdown: true, endsAt: { not: null } }, orderBy: { endsAt: "asc" } });
  return rows.map((o) => ({ id: o.id, name: o.name, label: o.label, endsAt: o.endsAt!.toISOString(), live: isLive(o, now) }));
}
