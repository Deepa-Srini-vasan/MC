/**
 * Google Merchant Center product feed (RSS 2.0 with the g: namespace). Pure: no database, tested by
 * src/lib/catalog/productFeed.test.ts. One item per active pack size; pack sizes of one product share
 * item_group_id. Served at /feeds/google.xml (src/app/feeds/google.xml/route.ts); data from
 * src/lib/catalog/productFeedData.ts. Meta (Facebook/Instagram) catalogues accept the same file.
 */

/** Google's category for packaged food: "Food, Beverages & Tobacco > Food Items". */
export const GOOGLE_FOOD_CATEGORY = "422";
export const FEED_LIMITS = { titleMax: 150, descMax: 5000 } as const;

export type FeedProduct = {
  id: string; slug: string; name: string; shortDesc: string; description: string; category: string;
  imageUrl: string | null; milletType: string | null; isBestSeller: boolean; isCombo: boolean;
  variants: { id: string; sku: string; label: string; mrpPaise: number; pricePaise: number; weightGrams: number; stock: number }[];
};

export type FeedItem = {
  id: string; groupId: string | null; title: string; description: string; link: string; imageLink: string;
  pricePaise: number; salePricePaise: number | null; inStock: boolean; productType: string; mpn: string;
  weightGrams: number; labels: string[];
};

export type FeedSkip = { productId: string; name: string; reason: "no_photo" | "no_packs" | "no_price" };

const abs = (base: string, u: string) => (/^https?:\/\//.test(u) ? u : `${base}${u.startsWith("/") ? "" : "/"}${u}`);

/** Collapses spaces and cuts at a word, with an ellipsis. */
export function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), Math.floor(max * 0.8)))}…`;
}

/** Plain text for descriptions: markdown and tags removed, spaces collapsed, cut at a word. */
export function plainText(s: string, max: number): string {
  return clip(s
    .replace(/<[^>]*>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_`>~|]+/g, " "), max);
}

/** Feed items, and the products Google would reject (no photo, no active packs, no price). */
export function feedItems(products: FeedProduct[], siteUrl: string): { items: FeedItem[]; skipped: FeedSkip[] } {
  const items: FeedItem[] = [];
  const skipped: FeedSkip[] = [];
  for (const p of products) {
    if (!p.imageUrl) { skipped.push({ productId: p.id, name: p.name, reason: "no_photo" }); continue; }
    const packs = p.variants.filter((v) => v.pricePaise > 0 && v.mrpPaise > 0);
    if (!p.variants.length) { skipped.push({ productId: p.id, name: p.name, reason: "no_packs" }); continue; }
    if (!packs.length) { skipped.push({ productId: p.id, name: p.name, reason: "no_price" }); continue; }
    const description = plainText(`${p.shortDesc}. ${p.description}`.replace(/\.\.\s/, ". "), FEED_LIMITS.descMax);
    const labels = [p.milletType ?? "", p.isBestSeller ? "bestseller" : "", p.isCombo ? "combo" : ""];
    for (const v of packs) {
      const regular = Math.max(v.mrpPaise, v.pricePaise);
      items.push({
        id: v.sku,
        groupId: packs.length > 1 ? p.id : null,
        title: clip(packs.length > 1 || p.variants.length > 1 ? `${p.name} – ${v.label}` : p.name, FEED_LIMITS.titleMax),
        description,
        link: `${siteUrl}/p/${p.slug}?v=${encodeURIComponent(v.id)}`,
        imageLink: abs(siteUrl, p.imageUrl),
        pricePaise: regular,
        salePricePaise: v.pricePaise < regular ? v.pricePaise : null,
        inStock: v.stock > 0,
        productType: p.category,
        mpn: v.sku,
        weightGrams: Math.max(1, v.weightGrams),
        labels,
      });
    }
  }
  return { items, skipped };
}

export const xmlEscape = (s: string) =>
  s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

const inr = (paise: number) => `${(paise / 100).toFixed(2)} INR`;

/** The RSS document. */
export function googleFeedXml(items: FeedItem[], meta: { siteUrl: string; brand: string; title: string }): string {
  const tag = (k: string, v: string | null | undefined) => (v ? `<g:${k}>${xmlEscape(v)}</g:${k}>` : "");
  const body = items.map((i) => [
    "<item>",
    tag("id", i.id),
    `<title>${xmlEscape(i.title)}</title>`,
    `<description>${xmlEscape(i.description)}</description>`,
    `<link>${xmlEscape(i.link)}</link>`,
    tag("image_link", i.imageLink),
    tag("availability", i.inStock ? "in_stock" : "out_of_stock"),
    tag("price", inr(i.pricePaise)),
    i.salePricePaise !== null ? tag("sale_price", inr(i.salePricePaise)) : "",
    tag("brand", meta.brand),
    tag("mpn", i.mpn),
    // Own-brand food without GS1 barcodes in the catalogue: tell Google there's no GTIN.
    tag("identifier_exists", "no"),
    tag("condition", "new"),
    tag("google_product_category", GOOGLE_FOOD_CATEGORY),
    tag("product_type", i.productType),
    tag("item_group_id", i.groupId),
    tag("shipping_weight", `${i.weightGrams} g`),
    ...i.labels.map((l, n) => tag(`custom_label_${n}`, l)),
    "</item>",
  ].filter(Boolean).join(""));
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>${xmlEscape(meta.title)}</title>
<link>${xmlEscape(meta.siteUrl)}</link>
<description>${xmlEscape(`${meta.brand} products`)}</description>
${body.join("\n")}
</channel>
</rss>
`;
}
