import type { TFn } from "@/i18n/core";

type Dyn = Pick<TFn, "dyn">;

/**
 * Catalogue labels in the visitor's language. The English labels live in src/lib/catalog/catalog.ts
 * (TAG_LABELS, PRICE_BANDS, PACK_BANDS, SORTS) and come in as the fallback, so anything new
 * shows in English until it gets a catalog.* key. No server imports: safe for client code
 * (pass the translator from getT() or useT()).
 */
export const milletLabel = (t: Dyn, m: string) => t.dyn(`catalog.millets.${m.trim().toLowerCase()}`, undefined, m);
export const tagLabel = (t: Dyn, tag: string, english?: string) => t.dyn(`catalog.tags.${tag}`, undefined, english ?? tag);
export const priceLabel = (t: Dyn, k: string, english: string) => t.dyn(`catalog.price.${k}`, undefined, english);
export const packLabel = (t: Dyn, k: string, english: string) => t.dyn(`catalog.pack.${k}`, undefined, english);
export const sortLabel = (t: Dyn, v: string, english: string) => t.dyn(`catalog.sort.${v || "popular"}`, undefined, english);
