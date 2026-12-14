/**
 * Build-your-own box: the pure maths (no database), shared by the server engine (./bundles) and the
 * builder page in the browser. The server always re-checks and re-prices boxes; the browser only
 * uses this to show a running price.
 *
 * All money is integer paise.
 */

export const BOX_SIZE_MIN = 2;
export const BOX_SIZE_MAX = 20;
export const BOX_PCT_MAX = 90;
/** One key per box in the cart (made in the browser); kept short and plain. */
export const BUNDLE_KEY_RE = /^[A-Za-z0-9_-]{6,40}$/;
export const BUNDLE_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

export type BundlePricing = "FIXED_PRICE" | "PERCENT_OFF";

/** The fields of a Bundle row the maths needs (a Prisma Bundle satisfies it). */
export type BundleRule = {
  id: string;
  slug: string;
  name: string;
  pricing: string;
  value: number;
  boxSize: number;
  categoryIds: string;
  productIds: string;
  maxPerItem: number;
  isActive: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
};

export const splitIds = (s: string | null | undefined) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);

/** Switched on and inside its schedule. */
export function isBundleLive(b: Pick<BundleRule, "isActive" | "startsAt" | "endsAt">, now = new Date()) {
  return b.isActive && (!b.startsAt || b.startsAt <= now) && (!b.endsAt || b.endsAt > now);
}

/** A pack may go in the box when its product, or its category, is on the box's lists. Empty lists = nothing. */
export function packEligible(b: Pick<BundleRule, "categoryIds" | "productIds">, p: { productId: string; categoryId: string }) {
  return splitIds(b.productIds).includes(p.productId) || splitIds(b.categoryIds).includes(p.categoryId);
}

/**
 * Discount for a complete box, given the sum of its packs' prices.
 * FIXED_PRICE: the box costs `value`, so the discount is sum − value (never negative, never above the sum).
 * PERCENT_OFF: `value`% of the sum, rounded down (capped at 90%).
 */
export function priceBox(b: Pick<BundleRule, "pricing" | "value">, sumPaise: number) {
  const sum = Math.max(0, Math.floor(sumPaise));
  if (sum === 0) return 0;
  if (b.pricing === "FIXED_PRICE") return Math.max(0, Math.min(sum, sum - Math.max(0, Math.floor(b.value))));
  const pct = Math.max(0, Math.min(BOX_PCT_MAX, Math.floor(b.value)));
  return Math.floor((sum * pct) / 100);
}

/**
 * Splits `amount` over lines in proportion to their value. Integer shares that add up exactly
 * (largest remainder; ties go to the earlier line) and never exceed a line's value.
 */
export function apportionByKey(amount: number, lines: { key: string; linePaise: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  const total = lines.reduce((s, l) => s + Math.max(0, l.linePaise), 0);
  const amt = Math.max(0, Math.min(Math.floor(amount), total));
  if (!total || amt <= 0) return out;
  const parts = lines.map((l, i) => {
    const v = Math.max(0, l.linePaise);
    const num = amt * v;
    const floor = Math.floor(num / total);
    return { key: l.key, i, floor, rem: num - floor * total, cap: v };
  });
  let left = amt - parts.reduce((s, p) => s + p.floor, 0);
  for (const p of [...parts].sort((a, b) => b.rem - a.rem || a.i - b.i)) {
    if (left <= 0) break;
    if (p.floor < p.cap) { p.floor++; left--; }
  }
  for (const p of parts) if (p.floor > 0) out[p.key] = (out[p.key] ?? 0) + p.floor;
  return out;
}

export type BoxLine = {
  key: string;
  variantId: string;
  productId: string;
  categoryId: string;
  qty: number;
  linePaise: number;
};

export type BoxCheck = { ok: true } | { ok: false; reason: "ended" | "short" | "over" | "ineligible" | "maxPerItem"; need?: number };

/** Checks one box: still live, exactly boxSize units, every pack eligible, no pack more than maxPerItem times. */
export function validateBox(b: BundleRule, lines: BoxLine[], now = new Date()): BoxCheck {
  if (!isBundleLive(b, now)) return { ok: false, reason: "ended" };
  if (lines.some((l) => !packEligible(b, l))) return { ok: false, reason: "ineligible" };
  if (b.maxPerItem > 0) {
    const per = new Map<string, number>();
    for (const l of lines) per.set(l.variantId, (per.get(l.variantId) ?? 0) + l.qty);
    if ([...per.values()].some((q) => q > b.maxPerItem)) return { ok: false, reason: "maxPerItem" };
  }
  const units = lines.reduce((s, l) => s + l.qty, 0);
  if (units < b.boxSize) return { ok: false, reason: "short", need: b.boxSize - units };
  if (units > b.boxSize) return { ok: false, reason: "over", need: units - b.boxSize };
  return { ok: true };
}

export type BoxResult = {
  complete: boolean;
  units: number;
  sumPaise: number;
  discountPaise: number;
  /** Discount per line key (adds up to discountPaise exactly). */
  perLine: Record<string, number>;
  check: BoxCheck;
};

/** Validates and prices one box. An invalid box gets no discount. */
export function evaluateBox(b: BundleRule, lines: BoxLine[], now = new Date()): BoxResult {
  const units = lines.reduce((s, l) => s + l.qty, 0);
  const sumPaise = lines.reduce((s, l) => s + l.linePaise, 0);
  const check = validateBox(b, lines, now);
  if (!check.ok) return { complete: false, units, sumPaise, discountPaise: 0, perLine: {}, check };
  const discountPaise = priceBox(b, sumPaise);
  return { complete: true, units, sumPaise, discountPaise, perLine: apportionByKey(discountPaise, lines.map((l) => ({ key: l.key, linePaise: l.linePaise }))), check };
}

/** Customer-facing words for boxes (kept together for translation). */
export const BOX_TEXT = {
  pickFor: (n: number, price: string) => `Pick any ${n} for ${price}`,
  anyPctOff: (n: number, pct: number) => `Any ${n}, ${pct}% off`,
  ended: "This box offer has ended, so these packs are at their usual price.",
  short: (n: number) => `Add ${n} more ${n === 1 ? "pack" : "packs"} to complete this box.`,
  over: (n: number) => `Remove ${n} ${n === 1 ? "pack" : "packs"}: this box holds fewer.`,
  ineligible: "Some packs in this box are no longer part of it.",
  maxPerItem: (n: number) => `This box allows at most ${n} of each pack.`,
  missing: "This box is no longer available, so these packs are at their usual price.",
  unavailable: "Some packs in this box are out of stock or unavailable.",
} as const;

const inr = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: p % 100 ? 2 : 0 })}`;

/** "Pick any 5 for ₹499" / "Any 6, 15% off". */
export function describeBox(b: Pick<BundleRule, "pricing" | "value" | "boxSize">) {
  return b.pricing === "FIXED_PRICE" ? BOX_TEXT.pickFor(b.boxSize, inr(b.value)) : BOX_TEXT.anyPctOff(b.boxSize, b.value);
}

/** Plain note for a box that didn't qualify. */
export function boxNote(b: Pick<BundleRule, "maxPerItem">, check: BoxCheck) {
  if (check.ok) return null;
  switch (check.reason) {
    case "ended": return BOX_TEXT.ended;
    case "short": return BOX_TEXT.short(check.need ?? 1);
    case "over": return BOX_TEXT.over(check.need ?? 1);
    case "ineligible": return BOX_TEXT.ineligible;
    case "maxPerItem": return BOX_TEXT.maxPerItem(b.maxPerItem);
  }
}

/** A fresh key for a box in the cart. */
export function newBundleKey() {
  const rnd = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `bx${rnd.slice(0, 22)}`;
}

/** The key a cart line is priced and taxed under: loose packs by variant, box packs by variant + box. */
export const lineKey = (variantId: string, bundleKey?: string | null) => (bundleKey ? `${variantId}#${bundleKey}` : variantId);
