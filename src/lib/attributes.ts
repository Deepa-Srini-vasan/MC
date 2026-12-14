import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { visibleProductWhere } from "./catalog";
import {
  FILTERABLE_TYPES, appliesTo, attributeName, displayValue, optionLabel, parseOptions,
  type AttrDef, type Locale3,
} from "./attributeRules";

export * from "./attributeRules";

/**
 * Custom product attributes. Staff define them on Admin → Catalogue → Product attributes and fill them in on
 * each product. The store shows them in "Product details" (product page, Compare, structured data) and offers
 * the filterable ones (Yes/No and choice lists) as filters on category and search pages: ?f_<key>=<code>.
 */

export const listAttributes = () => db.productAttribute.findMany({ orderBy: [{ sort: "asc" }, { createdAt: "asc" }] });

export type DetailRow = { key: string; name: string; value: string };

/** "Product details" rows for products, in the attribute order, only those staff chose to show. */
export async function detailsFor(productIds: string[], locale: Locale3, yesNo: { yes: string; no: string }): Promise<Map<string, DetailRow[]>> {
  const out = new Map<string, DetailRow[]>(productIds.map((id) => [id, []]));
  if (!productIds.length) return out;
  const rows = await db.productAttributeValue.findMany({
    where: { productId: { in: productIds }, attribute: { showOnProduct: true } },
    include: { attribute: true },
  });
  rows.sort((a, b) => a.attribute.sort - b.attribute.sort || +a.attribute.createdAt - +b.attribute.createdAt);
  const numberLocale = locale === "ta" ? "ta-IN" : locale === "hi" ? "hi-IN" : "en-IN";
  for (const r of rows) {
    const value = displayValue(r.attribute, r, locale, yesNo, numberLocale);
    if (value) out.get(r.productId)?.push({ key: r.attribute.key, name: attributeName(r.attribute, locale), value });
  }
  return out;
}

/** Matches one code in a comma-separated MULTI value exactly (so "kids" never matches "kids-tiffin"). */
const codeWhere = (c: string): Prisma.ProductAttributeValueWhereInput => ({
  OR: [{ value: c }, { value: { startsWith: `${c},` } }, { value: { endsWith: `,${c}` } }, { value: { contains: `,${c},` } }],
});

/**
 * Product conditions for attribute filters ({ key: code }). Unknown or non-filterable attributes, and codes
 * that aren't in the list, are ignored rather than emptying the page (old links keep working).
 */
export async function attributeFilterWhere(filters: Record<string, string>): Promise<Prisma.ProductWhereInput[]> {
  const keys = Object.keys(filters);
  if (!keys.length) return [];
  const attrs = await db.productAttribute.findMany({ where: { key: { in: keys }, filterable: true } });
  const out: Prisma.ProductWhereInput[] = [];
  for (const a of attrs) {
    const code = filters[a.key];
    if (a.type === "YES_NO") {
      if (code === "yes") out.push({ attributeValues: { some: { attributeId: a.id, value: "yes" } } });
    } else if ((a.type === "CHOICE" || a.type === "MULTI") && parseOptions(a.options).some((o) => o.code === code)) {
      out.push({ attributeValues: { some: { attributeId: a.id, ...codeWhere(code) } } });
    }
  }
  return out;
}

export type AttributeFacet = { key: string; name: string; type: "YES_NO" | "CHOICE" | "MULTI"; options: { code: string; label: string }[] };

/**
 * Filter groups for a listing: filterable attributes used by on-sale products in this category (or all),
 * with only the choices that some of those products have.
 */
export async function attributeFacets(categorySlug: string | null, locale: Locale3, yesLabel: string): Promise<AttributeFacet[]> {
  const attrs = (await db.productAttribute.findMany({ where: { filterable: true }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }] }))
    .filter((a) => (FILTERABLE_TYPES as readonly string[]).includes(a.type));
  if (!attrs.length) return [];
  const category = categorySlug && categorySlug !== "all" ? await db.category.findUnique({ where: { slug: categorySlug }, select: { id: true, parentId: true, children: { select: { id: true } } } }) : null;
  // On a main category's page, attributes for any of its sub-categories count too.
  const scoped = category ? attrs.filter((a) => appliesTo(a, category.id, category.parentId) || category.children.some((c) => appliesTo(a, c.id, category.id) && a.categoryIds !== "")) : attrs;
  if (!scoped.length) return [];
  const values = await db.productAttributeValue.findMany({
    where: { attributeId: { in: scoped.map((a) => a.id) }, product: { AND: [visibleProductWhere(), ...(category ? [{ OR: [{ categoryId: category.id }, { category: { parentId: category.id } }] }] : [])] } },
    select: { attributeId: true, value: true },
  });
  const used = new Map<string, Set<string>>();
  for (const v of values) {
    const set = used.get(v.attributeId) ?? new Set<string>();
    for (const c of v.value.split(",")) set.add(c);
    used.set(v.attributeId, set);
  }
  const out: AttributeFacet[] = [];
  for (const a of scoped) {
    const inUse = used.get(a.id);
    if (!inUse?.size) continue;
    const options = a.type === "YES_NO"
      ? (inUse.has("yes") ? [{ code: "yes", label: yesLabel }] : [])
      : parseOptions(a.options).filter((o) => inUse.has(o.code)).map((o) => ({ code: o.code, label: optionLabel(o, locale) }));
    if (options.length) out.push({ key: a.key, name: attributeName(a, locale), type: a.type as AttributeFacet["type"], options });
  }
  return out;
}

/** The attributes that apply to a product's category, with its current values (admin product page). */
export async function attributesForProduct(productId: string, categoryId: string) {
  const [attrs, values, cat] = await Promise.all([
    listAttributes(), db.productAttributeValue.findMany({ where: { productId } }),
    db.category.findUnique({ where: { id: categoryId }, select: { parentId: true } }),
  ]);
  const parentId = cat?.parentId ?? null;
  const byAttr = new Map(values.map((v) => [v.attributeId, v]));
  const applies = attrs.filter((a) => appliesTo(a, categoryId, parentId));
  // Values for attributes that no longer apply (the category changed) are shown too, so nothing is lost silently.
  const extra = attrs.filter((a) => !appliesTo(a, categoryId, parentId) && byAttr.has(a.id));
  return [...applies, ...extra].map((a) => ({ attr: a as AttrDef, value: byAttr.get(a.id) ?? null, applies: appliesTo(a, categoryId, parentId) }));
}
