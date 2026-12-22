import { db, ci } from "@/lib/core/db";
import { getLocale } from "@/i18n/server";
import type { Locale } from "@/i18n/config";

/**
 * Overlays the Tamil / Hindi text staff entered (Admin → Translations) onto storefront data.
 * One batched query per call; every field falls back to English on its own (empty = English).
 * English requests (and admin/scripts, which are always English) pass straight through.
 *
 *   const cards = await localizeProducts(cards);           // name (and any other product field present)
 *   const [cat] = await localizeCategories([p.category]);
 *   const list  = await localizeArticles(rows);            // title, excerpt, body, ingredients, steps
 *
 * Only fields the row already has are replaced, so it works for cards, full products and partial selects.
 */

export const PRODUCT_TR_FIELDS = ["name", "shortDesc", "description", "ingredients", "allergens", "howToCook", "storage", "seoTitle", "seoDesc"] as const;
export const CATEGORY_TR_FIELDS = ["name", "description"] as const;
export const ARTICLE_TR_FIELDS = ["title", "excerpt", "body", "ingredients", "steps"] as const;

type Row = { id: string };
type TrRow = Record<string, unknown>;

async function target(locale?: Locale) {
  const l = locale ?? (await getLocale());
  return l === "en" ? null : l;
}

const filled = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

function overlay<T extends Row>(rows: T[], byId: Map<string, TrRow>, fields: readonly string[]): T[] {
  if (!byId.size) return rows;
  return rows.map((r) => {
    const tr = byId.get(r.id);
    if (!tr) return r;
    const out: Record<string, unknown> = { ...r };
    for (const f of fields) if (f in out && filled(tr[f])) out[f] = tr[f];
    return out as T;
  });
}

export async function localizeProducts<T extends Row>(rows: T[], locale?: Locale): Promise<T[]> {
  const l = await target(locale);
  if (!l || !rows.length) return rows;
  const trs = await db.productTranslation.findMany({ where: { locale: l, productId: { in: [...new Set(rows.map((r) => r.id))] } } });
  const byId = new Map<string, TrRow>(
    trs.map((t) => [
      t.productId,
      // A translated short description is a better meta description than the English SEO text.
      { ...t, seoDesc: t.seoDesc || t.shortDesc || null },
    ]),
  );
  return overlay(rows, byId, PRODUCT_TR_FIELDS);
}

export async function localizeCategories<T extends Row>(rows: T[], locale?: Locale): Promise<T[]> {
  const l = await target(locale);
  if (!l || !rows.length) return rows;
  const trs = await db.categoryTranslation.findMany({ where: { locale: l, categoryId: { in: [...new Set(rows.map((r) => r.id))] } } });
  return overlay(rows, new Map(trs.map((t) => [t.categoryId, t as TrRow])), CATEGORY_TR_FIELDS);
}

export async function localizeArticles<T extends Row>(rows: T[], locale?: Locale): Promise<T[]> {
  const l = await target(locale);
  if (!l || !rows.length) return rows;
  const trs = await db.articleTranslation.findMany({ where: { locale: l, articleId: { in: [...new Set(rows.map((r) => r.id))] } } });
  return overlay(rows, new Map(trs.map((t) => [t.articleId, t as TrRow])), ARTICLE_TR_FIELDS);
}

/** Single-row helpers. */
export const localizeProduct = async <T extends Row>(row: T, locale?: Locale) => (await localizeProducts([row], locale))[0];
export const localizeArticle = async <T extends Row>(row: T, locale?: Locale) => (await localizeArticles([row], locale))[0];

/** Tamil/Hindi search: ids of products whose translated name or short description matches. */
export async function translatedProductIds(terms: string[], locale?: Locale): Promise<string[]> {
  const l = await target(locale);
  const ts = terms.map((t) => t.trim()).filter(Boolean);
  if (!l || !ts.length) return [];
  const rows = await db.productTranslation.findMany({
    where: { locale: l, OR: ts.flatMap((t) => [{ name: ci(t) }, { shortDesc: ci(t) }]) },
    select: { productId: true },
  });
  return [...new Set(rows.map((r) => r.productId))];
}
