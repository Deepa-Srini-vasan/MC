/**
 * Product approval rules (pure; tested in productApproval.test.ts). Database work: src/lib/catalog/productApproval.ts.
 *
 * When Settings → "Product approval" is on, staff other than admins can still edit hidden products and
 * pack sizes freely (customers don't see them), but these wait for an admin:
 *  - making a product or a pack size live;
 *  - any change to a live product's details or photo;
 *  - a price or MRP change on a live pack size of a live product.
 * Hiding something is never held: it is the safe direction.
 */

export const CHANGE_STATUS = {
  PENDING: { label: "Waiting for approval", cls: "bg-grain-100 text-grain-700" },
  APPROVED: { label: "Approved", cls: "bg-leaf-100 text-leaf-800" },
  REJECTED: { label: "Rejected", cls: "bg-red-50 text-red-700" },
  WITHDRAWN: { label: "Withdrawn", cls: "bg-line text-ink-soft" },
} as const;

export const PRODUCT_FIELDS: Record<string, string> = {
  name: "Name", slug: "Web address (slug)", categoryId: "Category", shortDesc: "Short description", description: "Description",
  ingredients: "Ingredients", allergens: "Allergens", howToCook: "How to cook", storage: "Storage", milletType: "Millet type",
  tags: "Tags", hsnCode: "HSN code", gstRatePct: "GST rate %", shelfLifeDays: "Shelf life (days)", imageColor: "Tile colour",
  imageUrl: "Photo", seoTitle: "SEO title", seoDesc: "SEO description", publishAt: "Go live on", unpublishAt: "Hide on",
  nutrition: "Nutrition", isActive: "Live on store", isBestSeller: "Best seller", isCombo: "Combo pack", isVeg: "Vegetarian",
};
export const VARIANT_FIELDS: Record<string, string> = { pricePaise: "Price", mrpPaise: "MRP", isActive: "On sale" };
const DATE_FIELDS = new Set(["publishAt", "unpublishAt"]);
const MONEY_FIELDS = new Set(["pricePaise", "mrpPaise"]);

export type Json = string | number | boolean | null;
export type Changes = Record<string, Json>;

const norm = (k: string, v: unknown): Json => {
  if (v === undefined || v === "") return null;
  if (v instanceof Date) return v.toISOString();
  if (DATE_FIELDS.has(k) && typeof v === "string") return new Date(v).toISOString();
  return v as Json;
};

/** Fields (from `fields`) whose proposed value differs from the current one. */
export function diffFields(current: Record<string, unknown>, proposed: Record<string, unknown>, fields: Record<string, string>) {
  const changes: Changes = {};
  const before: Changes = {};
  for (const k of Object.keys(fields)) {
    if (!(k in proposed)) continue;
    const a = norm(k, current[k]);
    const b = norm(k, proposed[k]);
    if (a !== b) { changes[k] = b; before[k] = a; }
  }
  return { changes, before };
}

/** A new request on top of a pending one: newer values win, the original "before" is kept; fields put back to how they were drop out. */
export function mergeChanges(pending: { changes: Changes; before: Changes }, next: { changes: Changes; before: Changes }) {
  const changes = { ...pending.changes, ...next.changes };
  const before = { ...next.before, ...pending.before };
  for (const k of Object.keys(changes)) if (changes[k] === before[k]) { delete changes[k]; delete before[k]; }
  return { changes, before };
}

/** Values ready for Prisma: ISO strings back to Dates. */
export function reviveChanges(changes: Changes): Record<string, unknown> {
  return Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, DATE_FIELDS.has(k) && typeof v === "string" ? new Date(v) : v]));
}

/** Fields that were changed by someone else after the request was made (the reviewer is warned). */
export function staleFields(current: Record<string, unknown>, before: Changes) {
  return Object.keys(before).filter((k) => norm(k, current[k]) !== before[k]);
}

/** Splits a product save into what applies now and what waits. */
export function splitProductSave(current: Record<string, unknown> & { isActive: boolean }, proposed: Record<string, unknown> & { isActive: boolean }) {
  const { changes, before } = diffFields(current, proposed, PRODUCT_FIELDS);
  // Hidden now, or being hidden: customers can't see it, so everything applies (going live is checked separately).
  if (!current.isActive || !proposed.isActive) {
    const goingLive = !current.isActive && proposed.isActive;
    const now = { ...changes };
    if (goingLive) delete now.isActive;
    return { now, held: goingLive ? { changes: { isActive: true }, before: { isActive: false } } : null };
  }
  return { now: {}, held: Object.keys(changes).length ? { changes, before } : null };
}

/** Same for a pack size. productLive: the product is live (isActive). */
export function splitVariantSave(productLive: boolean, current: Record<string, unknown> & { isActive: boolean }, proposed: Record<string, unknown> & { isActive: boolean }) {
  const all = Object.keys(proposed);
  const { changes, before } = diffFields(current, proposed, VARIANT_FIELDS);
  const rest = Object.fromEntries(all.filter((k) => !(k in VARIANT_FIELDS)).map((k) => [k, proposed[k]]));
  if (!productLive || !proposed.isActive || !Object.keys(changes).length) return { now: { ...rest, ...changes }, held: null };
  // Live product, pack size live or going live: price, MRP and going live wait.
  return { now: rest, held: { changes, before } };
}

const rupee = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: p % 100 ? 2 : 0 })}`;
/** A value as the reviewer reads it. */
export function showValue(field: string, v: Json, names: { category?: Record<string, string> } = {}): string {
  if (v === null) return "(empty)";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (MONEY_FIELDS.has(field) && typeof v === "number") return rupee(v);
  if (DATE_FIELDS.has(field) && typeof v === "string") return new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) + " IST";
  if (field === "categoryId" && typeof v === "string") return names.category?.[v] ?? "(another category)";
  if (field === "nutrition" && typeof v === "string") {
    try {
      return (JSON.parse(v) as { label: string; value: string }[]).map((n) => `${n.label} ${n.value}`).join(", ") || "(none)";
    } catch {
      return v;
    }
  }
  const s = String(v);
  return s.length > 400 ? `${s.slice(0, 400)}…` : s;
}

/** One line for lists and the activity log: "Price ₹120 → ₹110, On sale". */
export function changeSummary(changes: Changes, before: Changes, fields: Record<string, string>) {
  return Object.keys(changes).map((k) => (MONEY_FIELDS.has(k) ? `${fields[k] ?? k} ${showValue(k, before[k] ?? null)} → ${showValue(k, changes[k])}` : k === "isActive" ? (changes[k] ? `make ${fields === VARIANT_FIELDS ? "on sale" : "live"}` : "hide") : fields[k] ?? k)).join(", ");
}
