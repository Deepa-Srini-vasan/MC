import { cache } from "react";
import type { Offer } from "@prisma/client";
import { db } from "@/lib/core/db";
import { expandCategoryList } from "@/lib/catalog/categories";

/**
 * Automatic offers: discounts that apply without a code (retail only).
 *
 * Kinds:
 *  - BUY_X_GET_Y      among eligible units, every (buy + get) units give the cheapest `get` free (repeatable)
 *  - BUNDLE_PRICE     "3 for ₹299": every `buyQty` eligible units cost `value` paise together (repeatable, QA-135)
 *  - PRODUCT_PERCENT  % off each eligible line
 *  - CART_PERCENT     % off the eligible subtotal once it reaches minCartPaise (capped by maxDiscountPaise)
 *  - CART_FLAT        ₹ off once the eligible subtotal reaches minCartPaise
 *  - FREE_GIFT        adds giftVariantId × 1 at ₹0 once the eligible subtotal reaches minCartPaise (if in stock)
 *
 * Offers don't stack with each other, except that one FREE_GIFT can ride along with one discount
 * offer. The combination worth most to the customer wins (priority breaks ties). Coupon stacking is
 * decided by the caller (see quoteCart), which runs the engine with `couponApplied` both ways.
 *
 * All money is integer paise.
 */

export { OFFER_TYPES, OFFER_TYPE_LABEL, APPLIES_TO, describeOffer, type OfferType } from "@/lib/marketing/offerText";

/** The fields of an Offer row the engine reads (a Prisma Offer satisfies it). */
export type OfferRule = Pick<
  Offer,
  | "id" | "name" | "label" | "type" | "value" | "maxDiscountPaise" | "minCartPaise" | "appliesTo" | "targetIds" | "buyQty" | "getQty"
  | "giftVariantId" | "stackWithCoupon" | "firstOrderOnly" | "tiers" | "priority" | "usageLimit" | "usedCount" | "startsAt" | "endsAt" | "isActive"
> & Partial<Pick<Offer, "maxUnits" | "unitsUsed">>;

/** Units an offer with a units cap can still discount (Infinity when it has no cap). */
export const unitsLeft = (o: Pick<OfferRule, "maxUnits" | "unitsUsed">) => (o.maxUnits == null ? Infinity : Math.max(0, o.maxUnits - (o.unitsUsed ?? 0)));

export type OfferLine = { variantId: string; productId: string; categoryId: string; qty: number; unitPaise: number; linePaise: number };

export type AppliedOffer = {
  id: string;
  name: string;
  label: string;
  type: string;
  discountPaise: number;
  /** Discount per cart line (variantId → paise); used to spread the offer for GST. Empty for gifts. */
  lines: Record<string, number>;
  /** FREE_GIFT only. */
  giftVariantId?: string;
  stackWithCoupon: boolean;
  /** Units discounted, for offers with a units cap (counted against maxUnits when the order is saved). */
  units?: number;
};

export type OfferNudge = { offerId: string; label: string; needPaise?: number; needQty?: number; progressPct: number };

export type OfferResult = {
  discountPaise: number;
  perLineDiscount: Record<string, number>;
  freeGifts: { variantId: string; qty: number; offerId: string; valuePaise: number }[];
  applied: AppliedOffer[];
  nudges: OfferNudge[];
  /** discount + value of gifts: what the combination is worth to the customer. */
  valuePaise: number;
};

export type OfferContext = {
  lines: OfferLine[];
  now: Date;
  isFirstOrder: boolean;
  tier: string;
  /** Only offers marked stackWithCoupon may apply. */
  couponApplied: boolean;
  /** Gift packs: price and units sellable (before this cart takes any). Missing = not available. */
  gifts: Record<string, { pricePaise: number; available: number }>;
};

export const ids = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

/** Live right now: switched on, inside its window, usage left. Customer-specific checks are separate. */
export function isLive(o: OfferRule, now: Date) {
  return o.isActive && (!o.startsAt || o.startsAt <= now) && (!o.endsAt || o.endsAt > now) && (o.usageLimit == null || o.usedCount < o.usageLimit) && unitsLeft(o) > 0;
}

/** Customer-specific checks: first order, loyalty tier. */
export function customerMayUse(o: OfferRule, isFirstOrder: boolean, tier: string) {
  if (o.firstOrderOnly && !isFirstOrder) return false;
  const t = ids(o.tiers);
  return !t.length || t.includes(tier);
}

export function lineMatches(o: Pick<OfferRule, "appliesTo" | "targetIds">, l: Pick<OfferLine, "variantId" | "productId" | "categoryId">) {
  if (o.appliesTo === "ALL") return true;
  const t = ids(o.targetIds);
  if (o.appliesTo === "CATEGORY") return t.includes(l.categoryId);
  if (o.appliesTo === "PRODUCT") return t.includes(l.productId);
  if (o.appliesTo === "VARIANT") return t.includes(l.variantId);
  return false;
}

/** Splits `amount` over lines in proportion to their value; shares add up exactly (largest remainder). */
export function apportion(amount: number, lines: { variantId: string; linePaise: number }[]): Record<string, number> {
  const total = lines.reduce((s, l) => s + l.linePaise, 0);
  const out: Record<string, number> = {};
  if (!total || amount <= 0) return out;
  const parts = lines.map((l) => {
    const exact = (amount * l.linePaise) / total;
    return { id: l.variantId, floor: Math.floor(exact), rem: exact - Math.floor(exact), cap: l.linePaise };
  });
  let left = amount - parts.reduce((s, p) => s + p.floor, 0);
  for (const p of [...parts].sort((a, b) => b.rem - a.rem)) {
    if (left <= 0) break;
    if (p.floor < p.cap) { p.floor++; left--; }
  }
  for (const p of parts) if (p.floor > 0) out[p.id] = (out[p.id] ?? 0) + p.floor;
  return out;
}

const sumOf = (m: Record<string, number>) => Object.values(m).reduce((s, v) => s + v, 0);

type Evaluated =
  | { kind: "discount"; offer: OfferRule; discountPaise: number; lines: Record<string, number>; units?: number }
  | { kind: "gift"; offer: OfferRule; variantId: string; valuePaise: number }
  | { kind: "nudge"; nudge: OfferNudge }
  | null;

/** What one offer would do to this cart on its own. */
export function evaluateOffer(o: OfferRule, ctx: Pick<OfferContext, "lines" | "gifts">): Evaluated {
  const eligible = ctx.lines.filter((l) => l.qty > 0 && lineMatches(o, l));
  const eligibleSub = eligible.reduce((s, l) => s + l.linePaise, 0);
  const min = Math.max(0, o.minCartPaise);
  const belowMin = eligibleSub < min;
  const valueNudge = (): Evaluated =>
    eligibleSub > 0 || o.appliesTo === "ALL"
      ? { kind: "nudge", nudge: { offerId: o.id, label: o.label, needPaise: min - eligibleSub, progressPct: Math.floor((eligibleSub * 100) / Math.max(1, min)) } }
      : null;

  switch (o.type) {
    case "BUY_X_GET_Y": {
      const buy = Math.max(1, o.buyQty), get = Math.max(1, o.getQty), group = buy + get;
      const units = eligible.flatMap((l) => Array.from({ length: l.qty }, () => ({ id: l.variantId, unit: l.unitPaise }))).sort((a, b) => b.unit - a.unit);
      const n = units.length;
      if (!n) return null;
      const freeCount = Math.floor(n / group) * get;
      const rem = n % group;
      if (belowMin) return valueNudge();
      if (freeCount === 0) {
        const need = group - rem;
        return need <= buy ? { kind: "nudge", nudge: { offerId: o.id, label: o.label, needQty: need, progressPct: Math.floor((rem * 100) / group) } } : null;
      }
      const lines: Record<string, number> = {};
      for (const u of units.slice(n - freeCount)) lines[u.id] = (lines[u.id] ?? 0) + u.unit;
      return { kind: "discount", offer: o, discountPaise: sumOf(lines), lines };
    }
    case "BUNDLE_PRICE": {
      const size = Math.max(2, o.buyQty), price = Math.max(0, o.value);
      const units = eligible.flatMap((l) => Array.from({ length: l.qty }, () => ({ id: l.variantId, unit: l.unitPaise }))).sort((a, b) => b.unit - a.unit);
      const n = units.length;
      if (!n) return null;
      if (belowMin) return valueNudge();
      const sets = Math.floor(n / size);
      if (sets === 0) return { kind: "nudge", nudge: { offerId: o.id, label: o.label, needQty: size - n, progressPct: Math.floor((n * 100) / size) } };
      const lines: Record<string, number> = {};
      // Dearest units form the sets, so the customer saves the most; each set's saving is shared by unit price.
      for (let s = 0; s < sets; s++) {
        const set = units.slice(s * size, (s + 1) * size);
        const full = set.reduce((t, u) => t + u.unit, 0);
        const save = Math.max(0, full - price);
        let given = 0;
        set.forEach((u, i) => {
          const part = i === set.length - 1 ? save - given : Math.floor((save * u.unit) / Math.max(1, full));
          given += part;
          if (part > 0) lines[u.id] = (lines[u.id] ?? 0) + part;
        });
      }
      const d = sumOf(lines);
      return d > 0 ? { kind: "discount", offer: o, discountPaise: d, lines } : null;
    }
    case "PRODUCT_PERCENT": {
      if (!eligible.length) return null;
      if (belowMin) return valueNudge();
      const pct = Math.min(100, Math.max(0, o.value));
      // A units cap (clearance of one batch) discounts only that many units; the rest sell at the usual price.
      let left = unitsLeft(o);
      if (left <= 0) return null;
      let lines: Record<string, number> = {};
      let units = 0;
      for (const l of eligible) {
        const n = Math.min(l.qty, left);
        if (n <= 0) break;
        left -= n;
        units += n;
        const d = Math.floor(((n === l.qty ? l.linePaise : l.unitPaise * n) * pct) / 100);
        if (d > 0) lines[l.variantId] = (lines[l.variantId] ?? 0) + d;
      }
      const total = sumOf(lines);
      if (o.maxDiscountPaise != null && total > o.maxDiscountPaise) lines = apportion(Math.max(0, o.maxDiscountPaise), eligible);
      const d = sumOf(lines);
      return d > 0 ? { kind: "discount", offer: o, discountPaise: d, lines, ...(o.maxUnits != null ? { units } : {}) } : null;
    }
    case "CART_PERCENT":
    case "CART_FLAT": {
      if (!eligible.length && o.appliesTo !== "ALL") return null;
      if (!eligibleSub) return null;
      if (belowMin) return valueNudge();
      let amount = o.type === "CART_PERCENT" ? Math.floor((eligibleSub * Math.min(100, Math.max(0, o.value))) / 100) : Math.max(0, o.value);
      if (o.maxDiscountPaise != null) amount = Math.min(amount, Math.max(0, o.maxDiscountPaise));
      amount = Math.min(amount, eligibleSub);
      return amount > 0 ? { kind: "discount", offer: o, discountPaise: amount, lines: apportion(amount, eligible) } : null;
    }
    case "FREE_GIFT": {
      const g = o.giftVariantId ? ctx.gifts[o.giftVariantId] : undefined;
      if (!g) return null;
      const inCart = ctx.lines.filter((l) => l.variantId === o.giftVariantId).reduce((s, l) => s + l.qty, 0);
      if (g.available - inCart < 1) return null; // out of stock: skip silently
      if (!eligibleSub && o.appliesTo !== "ALL") return null;
      if (belowMin || !eligibleSub) return valueNudge();
      return { kind: "gift", offer: o, variantId: o.giftVariantId!, valuePaise: g.pricePaise };
    }
  }
  return null;
}

const better = (a: { value: number; priority: number }, b: { value: number; priority: number } | null) =>
  !b || a.value > b.value || (a.value === b.value && a.priority > b.priority);

/** Pure core: picks the best combination of offers for this cart. */
export function resolveOffers(offers: OfferRule[], ctx: OfferContext): OfferResult {
  let bestDiscount: Extract<Evaluated, { kind: "discount" }> | null = null;
  let bestGift: Extract<Evaluated, { kind: "gift" }> | null = null;
  const nudges: OfferNudge[] = [];
  for (const o of offers) {
    if (!isLive(o, ctx.now) || !customerMayUse(o, ctx.isFirstOrder, ctx.tier)) continue;
    if (ctx.couponApplied && !o.stackWithCoupon) continue;
    const e = evaluateOffer(o, ctx);
    if (!e) continue;
    if (e.kind === "nudge") nudges.push(e.nudge);
    else if (e.kind === "discount") {
      if (better({ value: e.discountPaise, priority: o.priority }, bestDiscount && { value: bestDiscount.discountPaise, priority: bestDiscount.offer.priority })) bestDiscount = e;
    } else if (better({ value: e.valuePaise, priority: o.priority }, bestGift && { value: bestGift.valuePaise, priority: bestGift.offer.priority })) bestGift = e;
  }

  // Never take more than the cart is worth.
  const subtotal = ctx.lines.reduce((s, l) => s + l.linePaise, 0);
  const applied: AppliedOffer[] = [];
  const perLineDiscount: Record<string, number> = {};
  let discountPaise = 0;
  if (bestDiscount) {
    const d = Math.min(bestDiscount.discountPaise, subtotal);
    for (const [k, v] of Object.entries(bestDiscount.lines)) perLineDiscount[k] = v;
    discountPaise = d;
    applied.push({ id: bestDiscount.offer.id, name: bestDiscount.offer.name, label: bestDiscount.offer.label, type: bestDiscount.offer.type, discountPaise: d, lines: { ...bestDiscount.lines }, stackWithCoupon: bestDiscount.offer.stackWithCoupon, ...(bestDiscount.units != null ? { units: bestDiscount.units } : {}) });
  }
  const freeGifts: OfferResult["freeGifts"] = [];
  if (bestGift) {
    freeGifts.push({ variantId: bestGift.variantId, qty: 1, offerId: bestGift.offer.id, valuePaise: bestGift.valuePaise });
    applied.push({ id: bestGift.offer.id, name: bestGift.offer.name, label: bestGift.offer.label, type: bestGift.offer.type, discountPaise: 0, lines: {}, giftVariantId: bestGift.variantId, stackWithCoupon: bestGift.offer.stackWithCoupon });
  }

  // Nudges: only for offers that would be worth more than what is applied now (gifts if no gift yet).
  const appliedIds = new Set(applied.map((a) => a.id));
  const useful = nudges.filter((n) => !appliedIds.has(n.offerId)).filter((n) => {
    const o = offers.find((x) => x.id === n.offerId)!;
    return o.type === "FREE_GIFT" ? !bestGift : true;
  });
  useful.sort((a, b) => (a.needQty != null ? 0 : 1) - (b.needQty != null ? 0 : 1) || (a.needPaise ?? 0) - (b.needPaise ?? 0) || b.progressPct - a.progressPct);

  return { discountPaise, perLineDiscount, freeGifts, applied, nudges: useful, valuePaise: discountPaise + (bestGift?.valuePaise ?? 0) };
}

/* ---------------- Database wrappers ---------------- */

/** Offers that are switched on and inside their window (usage limits checked by the engine). Cached per request. */
export const activeOffers = cache(async (now: Date = new Date()) => {
  const rows = await db.offer.findMany({
    where: { isActive: true, OR: [{ startsAt: null }, { startsAt: { lte: now } }], AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }] },
    orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
  });
  const live = rows.filter((o) => isLive(o, now));
  // An offer on a main category covers its sub-categories too.
  return Promise.all(live.map(async (o) => (o.appliesTo === "CATEGORY" ? { ...o, targetIds: await expandCategoryList(o.targetIds) } : o)));
});

/** Has this customer placed an order before (any retail order that wasn't cancelled)? Guests count as first-time. */
export async function isFirstOrderFor(userId: string | null | undefined) {
  if (!userId) return true;
  const n = await db.order.count({ where: { userId, channel: "RETAIL", status: { notIn: ["CANCELLED"] } } });
  return n === 0;
}

/** Loads gift packs (price + sellable stock) for the FREE_GIFT offers given. */
export async function giftStock(offers: OfferRule[], now = new Date()) {
  const giftIds = [...new Set(offers.filter((o) => o.type === "FREE_GIFT" && o.giftVariantId).map((o) => o.giftVariantId!))];
  if (!giftIds.length) return { gifts: {} as OfferContext["gifts"], variants: [] };
  const variants = await db.variant.findMany({
    // Gift packs follow the product's publish schedule too (same rule as visibleProductWhere in catalog.ts,
    // inlined because catalog.ts imports this file).
    where: {
      id: { in: giftIds }, isActive: true,
      product: { isActive: true, AND: [{ OR: [{ publishAt: null }, { publishAt: { lte: now } }] }, { OR: [{ unpublishAt: null }, { unpublishAt: { gt: now } }] }] },
    },
    include: { product: true, batches: { where: { expiryDate: { gt: now }, qtyOnHand: { gt: 0 }, recalledAt: null } } },
  });
  const gifts: OfferContext["gifts"] = {};
  for (const v of variants) gifts[v.id] = { pricePaise: v.pricePaise, available: v.batches.reduce((s, b) => s + b.qtyOnHand, 0) };
  return { gifts, variants };
}

/** DB wrapper around resolveOffers. */
export async function applyOffers(input: {
  lines: OfferLine[];
  subtotal?: number;
  userId?: string | null;
  isFirstOrder?: boolean;
  tier: string;
  couponApplied: boolean;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const offers = await activeOffers(now);
  if (!offers.length) return { result: emptyResult(), giftVariants: [] };
  const isFirstOrder = input.isFirstOrder ?? (await isFirstOrderFor(input.userId));
  const { gifts, variants } = await giftStock(offers, now);
  const result = resolveOffers(offers, { lines: input.lines, now, isFirstOrder, tier: input.tier, couponApplied: input.couponApplied, gifts });
  return { result, giftVariants: variants };
}

export const emptyResult = (): OfferResult => ({ discountPaise: 0, perLineDiscount: {}, freeGifts: [], applied: [], nudges: [], valuePaise: 0 });

/* ---------------- Badges for product cards ---------------- */

/** Short ribbon text for a card ("Buy 2 Get 1", "Extra 10% off"). Null when the offer isn't product-specific. */
export function badgeText(o: OfferRule): string | null {
  if (o.type === "BUY_X_GET_Y") return `Buy ${o.buyQty} Get ${o.getQty}`;
  if (o.type === "BUNDLE_PRICE") return `Any ${o.buyQty} for ₹${(o.value / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  if (o.type === "PRODUCT_PERCENT") return `Extra ${o.value}% off`;
  if (o.appliesTo === "ALL") return null; // store-wide cart offers would sit on every card
  if (o.type === "CART_PERCENT") return `${o.value}% off in cart`;
  if (o.type === "CART_FLAT") return `₹${Math.round(o.value / 100)} off in cart`;
  if (o.type === "FREE_GIFT") return "Free gift offer";
  return null;
}

/** Pure: the best badge for one product among live offers. Tier-only and first-order offers aren't advertised on cards. */
export function badgeFor(offers: (OfferRule & { showCountdown?: boolean })[], p: { productId: string; categoryId: string; variantIds: string[] }): OfferBadge | null {
  for (const o of offers) {
    if (ids(o.tiers).length || o.firstOrderOnly) continue;
    const hit = p.variantIds.some((variantId) => lineMatches(o, { variantId, productId: p.productId, categoryId: p.categoryId }));
    const text = hit ? badgeText(o) : null;
    // Flash sales (showCountdown) also carry their end time for the "Ends in …" chip.
    if (text) return o.showCountdown && o.endsAt ? { text, label: o.label, endsAt: o.endsAt.toISOString() } : { text, label: o.label };
  }
  return null;
}

export type OfferBadge = { text: string; label: string; endsAt?: string };

/** Offer ribbons for products (by id). Offers come sorted by priority, so the first match wins. */
export async function offerBadgesFor(productIds: string[]): Promise<Map<string, OfferBadge>> {
  const out = new Map<string, OfferBadge>();
  if (!productIds.length) return out;
  const offers = await activeOffers(new Date());
  if (!offers.length) return out;
  const products = await db.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, categoryId: true, variants: { where: { isActive: true }, select: { id: true } } },
  });
  for (const p of products) {
    const b = badgeFor(offers, { productId: p.id, categoryId: p.categoryId, variantIds: p.variants.map((v) => v.id) });
    if (b) out.set(p.id, b);
  }
  return out;
}

/* ---------------- Order history ---------------- */

/** Parses Order.offersApplied (JSON). Tolerates old/blank values. */
export function parseOffersApplied(raw: string | null | undefined): AppliedOffer[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v)
      ? v.filter((x) => x && typeof x.id === "string").map((x) => ({
          id: x.id, name: String(x.name ?? ""), label: String(x.label ?? x.name ?? ""), type: String(x.type ?? ""),
          discountPaise: Math.max(0, Math.round(Number(x.discountPaise) || 0)),
          lines: x.lines && typeof x.lines === "object" ? Object.fromEntries(Object.entries(x.lines).map(([k, n]) => [k, Math.max(0, Math.round(Number(n) || 0))])) : {},
          ...(x.giftVariantId ? { giftVariantId: String(x.giftVariantId) } : {}),
          stackWithCoupon: x.stackWithCoupon !== false,
          ...(Number(x.units) > 0 ? { units: Math.round(Number(x.units)) } : {}),
        }))
      : [];
  } catch {
    return [];
  }
}
