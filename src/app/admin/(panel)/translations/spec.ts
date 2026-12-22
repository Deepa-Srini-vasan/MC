import { db } from "@/lib/core/db";

/** What can be translated in Admin → Translations, and which fields each has. */
export const TR_KINDS = ["products", "categories", "recipes"] as const;
export type TrKind = (typeof TR_KINDS)[number];
export const TR_LOCALES = [
  { code: "ta", label: "Tamil", native: "தமிழ்", htmlLang: "ta-IN" },
  { code: "hi", label: "Hindi", native: "हिन्दी", htmlLang: "hi-IN" },
  { code: "te", label: "Telugu", native: "తెలుగు", htmlLang: "te-IN" },
  { code: "ml", label: "Malayalam", native: "മലയാളം", htmlLang: "ml-IN" },
  { code: "kn", label: "Kannada", native: "ಕನ್ನಡ", htmlLang: "kn-IN" },
] as const;
export type TrLocale = (typeof TR_LOCALES)[number]["code"];

export type TrField = { key: string; label: string; multiline?: boolean; hint?: string };

export const TR_FIELDS: Record<TrKind, TrField[]> = {
  products: [
    { key: "name", label: "Name", hint: "Usually leave empty: product names stay in English." },
    { key: "shortDesc", label: "Short description" },
    { key: "description", label: "Description", multiline: true },
    { key: "ingredients", label: "Ingredients", multiline: true, hint: "Must match the pack label." },
    { key: "allergens", label: "Allergens", multiline: true, hint: "Must match the pack label." },
    { key: "howToCook", label: "How to cook", multiline: true },
    { key: "storage", label: "Storage", multiline: true },
    { key: "seoTitle", label: "SEO title" },
    { key: "seoDesc", label: "SEO description", multiline: true },
  ],
  categories: [
    { key: "name", label: "Name" },
    { key: "description", label: "Description", multiline: true },
  ],
  recipes: [
    { key: "title", label: "Title" },
    { key: "excerpt", label: "Excerpt", multiline: true },
    { key: "ingredients", label: "Ingredients (one per line)", multiline: true },
    { key: "steps", label: "Steps (one per line)", multiline: true },
    { key: "body", label: "Story / tips (Markdown)", multiline: true },
  ],
};

export const TR_TAB_LABEL: Record<TrKind, string> = { products: "Products", categories: "Categories", recipes: "Recipes" };
export const isTrKind = (v: unknown): v is TrKind => typeof v === "string" && (TR_KINDS as readonly string[]).includes(v);

type Text = Record<string, string | null | undefined>;
export type TrItem = { id: string; title: string; slug: string; english: Text; tr: Record<TrLocale, Text> };

/** Fields worth translating for this row: those with English text (plus name/title, always). */
export function countable(kind: TrKind, english: Text) {
  return TR_FIELDS[kind].filter((f) => (f.key === "name" && kind === "products" ? false : !!english[f.key]?.trim()));
}

/** "4/7": translated fields out of the fields that have English text (product names don't count). */
export function completeness(kind: TrKind, item: TrItem, locale: TrLocale) {
  const fields = countable(kind, item.english);
  const done = fields.filter((f) => !!item.tr[locale]?.[f.key]?.trim()).length;
  return { done, total: fields.length };
}

const pick = (row: object | null | undefined, keys: string[]): Text =>
  Object.fromEntries(keys.map((k) => [k, ((row as Record<string, unknown> | null | undefined)?.[k] as string | null | undefined) ?? null]));

/** Rows with their English text and both translations (one item when `id` is given). */
export async function loadItems(kind: TrKind, id?: string): Promise<TrItem[]> {
  const keys = TR_FIELDS[kind].map((f) => f.key);
  const byLocale = <T extends { locale: string }>(rows: T[]) =>
    Object.fromEntries(TR_LOCALES.map((l) => [l.code, pick(rows.find((r) => r.locale === l.code), keys)])) as Record<TrLocale, Text>;
  if (kind === "products") {
    const rows = await db.product.findMany({ where: id ? { id } : {}, orderBy: { name: "asc" }, include: { translations: true } });
    return rows.map((r) => ({ id: r.id, title: r.name, slug: `/p/${r.slug}`, english: pick(r, keys), tr: byLocale(r.translations) }));
  }
  if (kind === "categories") {
    const rows = await db.category.findMany({ where: id ? { id } : {}, orderBy: { sortOrder: "asc" }, include: { translations: true } });
    return rows.map((r) => ({ id: r.id, title: r.name, slug: `/c/${r.slug}`, english: pick(r, keys), tr: byLocale(r.translations) }));
  }
  const rows = await db.article.findMany({ where: id ? { id } : {}, orderBy: { publishedAt: "desc" } });
  const trs = await db.articleTranslation.findMany({ where: { articleId: { in: rows.map((r) => r.id) } } });
  return rows.map((r) => ({ id: r.id, title: r.title, slug: `/recipes/${r.slug}`, english: pick(r, keys), tr: byLocale(trs.filter((t) => t.articleId === r.id)) }));
}
