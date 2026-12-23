import { shippingRuleFor, shippingTerms, weightedFee, type ExpressOption } from "@/lib/shipping/shippingRules";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { checkReferral, pointsBalance } from "@/lib/marketing/loyalty";
import { currentTier, tierFreeShippingAbove } from "@/lib/marketing/loyaltyTiers";
import { applyOffers, emptyResult, isFirstOrderFor, type OfferNudge, type OfferResult } from "@/lib/marketing/offers";
import { walletBalance } from "@/lib/payments/wallet";
import { BUNDLE_ID_RE, BUNDLE_KEY_RE, evaluateCartBoxes, lineKey, type BoxLine, type QuoteBox } from "@/lib/catalog/bundles";

/** A cart line. Packs bought as part of a build-your-own box carry the box's bundleId and bundleKey. */
export type CartLineInput = { variantId: string; qty: number; bundleId?: string | null; bundleKey?: string | null };

export type PricedLine = {
  variantId: string;
  productId: string;
  productSlug: string;
  productName: string;
  variantLabel: string;
  sku: string;
  hsnCode: string;
  gstRatePct: number;
  qty: number;
  unitPaise: number;
  mrpPaise: number;
  linePaise: number;
  available: number;
  imageColor: string;
  /** Real product photo, when one is uploaded (the drawn pack is shown otherwise). */
  imageUrl?: string | null;
  netGrams: number;
  /** Added by a free-gift offer at ₹0 (only in Quote.freeGifts). */
  isFreeGift?: boolean;
  /** Unique per line: the variant id for loose packs, `${variantId}#${bundleKey}` for packs in a box. */
  key?: string;
  /** Build-your-own box this pack belongs to (see ./bundles). */
  bundleId?: string;
  bundleKey?: string;
};

/** An automatic offer on the quote (and stored as JSON on the order). */
export type QuoteOffer = {
  id: string;
  name: string;
  label: string;
  type: string;
  discountPaise: number;
  /** Discount per cart line (variantId → paise), so GST can be worked out line by line. */
  lines: Record<string, number>;
  giftVariantId?: string;
  /** Units discounted by an offer with a units cap. */
  units?: number;
};

export type Quote = {
  lines: PricedLine[];
  subtotalPaise: number;
  mrpTotalPaise: number;
  discountPaise: number;
  coupon: { code: string; description: string } | null;
  couponError: string | null;
  /** Smallest item value (subtotalPaise) that can be ordered; 0 = no minimum. */
  minOrderPaise: number;
  /** Referral code used for a friend's first-order discount. */
  referral: { code: string; referrerId: string; description: string } | null;
  /** Subscribe-and-save discount (part of discountPaise). */
  subscriptionDiscountPaise: number;
  /** Discount for paying online at checkout (part of discountPaise). */
  prepaidDiscountPaise?: number;
  /** What paying online would take off (shown to COD shoppers as a nudge); 0 when the store has no such offer. */
  prepaidOfferPaise?: number;
  points: { balance: number; maxRedeemable: number; redeemed: number; valuePaise: number; minRedeem: number };
  shippingPaise: number;
  codFeePaise: number;
  /** Gift wrapping chosen at checkout (taxed like shipping). Optional so other quote builders (B2B) needn't set it. */
  giftWrap?: boolean;
  giftWrapPaise?: number;
  totalPaise: number;
  taxPaise: number;
  freeShippingAbovePaise: number;
  codAllowed: boolean;
  problems: string[];
  /** Priced for delivery by our own riders (a slot must be picked). */
  localDelivery?: boolean;
  /** Parcel weight in grams (packaging included), used for weight-based delivery fees. */
  parcelGrams?: number;
  /** Name of the location-based shipping rule used (staff-facing), or null for the usual fee. */
  shippingRule?: string | null;
  /** Express delivery offered for this address (shipping rule with an express fee), whether or not it was chosen. */
  expressOffer?: ExpressOption | null;
  /** Priced with express delivery: shippingPaise includes the express fee. */
  express?: boolean;
  /** Automatic offers (retail only). Part of discountPaise. Optional so other quote builders (B2B) needn't set them. */
  offerDiscountPaise?: number;
  offersApplied?: QuoteOffer[];
  /** Packs added free by an offer: unitPaise and linePaise are 0. Not part of `lines`. */
  freeGifts?: PricedLine[];
  /** "Add ₹120 more to get …" hints, best first. */
  offerNudges?: OfferNudge[];
  /** Explains why a coupon or an offer was left out (they can't be combined). */
  offerNote?: string | null;
  /**
   * Store wallet (retail checkout). A payment method, not a discount: totalPaise and GST are unchanged.
   * usedPaise is taken from the wallet; payablePaise (total − usedPaise) is paid online or in cash.
   * coversAll: the wallet pays the whole order (no COD fee; the order's payment method becomes WALLET).
   */
  wallet?: { balance: number; usedPaise: number; coversAll: boolean };
  payablePaise?: number;
  /**
   * Build-your-own boxes in the cart (retail). Their discount is part of discountPaise (not of
   * offerDiscountPaise) and is spread over each box's lines for GST like an offer.
   */
  boxes?: QuoteBox[];
  boxDiscountPaise?: number;
};

/**
 * Line amounts after discounts (GST inclusive), shared by checkout and the invoice so both agree
 * to the paisa. Offer discounts belong to specific lines; every other reduction (coupon, referral,
 * subscription, pay-online, points) is spread over what's left of each line in proportion.
 */
export function netLineAmounts(lines: { key: string; linePaise: number }[], offerByKey: Record<string, number>, otherReducePaise: number) {
  const bases = lines.map((l) => Math.max(0, l.linePaise - Math.min(l.linePaise, offerByKey[l.key] ?? 0)));
  const baseTotal = bases.reduce((s, b) => s + b, 0);
  return bases.map((b) => b - (baseTotal ? Math.round((otherReducePaise * b) / baseTotal) : 0));
}

/** Tax contained in a tax-inclusive amount. */
export const inclusiveTax = (amountPaise: number, ratePct: number) =>
  Math.round((amountPaise * ratePct) / (100 + ratePct));

/**
 * Prices a cart on the server. The browser cart only holds variant ids and quantities;
 * every price, stock level and discount is recalculated here.
 */
export async function quoteCart(
  input: CartLineInput[],
  opts: {
    couponCode?: string | null;
    paymentMethod?: "ONLINE" | "COD";
    codAllowedForPincode?: boolean;
    userId?: string | null;
    /**
     * Guest checkout (no OTP, so the mobile number isn't proven): member prices only, no first-order offers
     * and no referral codes, so typing someone else's number, or a made-up one, gains nothing.
     */
    guest?: boolean;
    redeemPoints?: number;
    subscriptionDiscountPct?: number;
    /** Apply the store's "pay online" discount (checkout only; needs paymentMethod ONLINE). */
    prepaidDiscount?: boolean;
    /** Customer asked for gift wrapping (only charged when the store offers it). */
    giftWrap?: boolean;
    /** Pay with store wallet money first (logged-in checkout). Applied after every discount. */
    useWallet?: boolean;
    /**
     * Delivered by our own riders (src/lib/shipping/localDelivery.ts localModeFor): the local delivery fee
     * replaces the courier fee; the free-shipping threshold applies the same way. Taxed like shipping.
     */
    localDelivery?: boolean;
    /** Customer chose express delivery (only where the address's shipping rule offers it; ignored for local delivery). */
    express?: boolean;
    /**
     * Where it's going, for location-based shipping rules (src/lib/shipping/shippingRules.ts): a rule's fee,
     * free-delivery threshold and COD switch replace the store's usual ones. Local delivery ignores rules.
     */
    destination?: { pincode: string; state?: string | null } | null;
  } = {},
): Promise<Quote> {
  const settings = await getSettings();
  const shipRule = opts.destination && !opts.localDelivery ? await shippingRuleFor(opts.destination.pincode, opts.destination.state) : null;
  const terms = shippingTerms(shipRule, { feePaise: settings.shippingFeePaise, freeAbovePaise: settings.freeShippingAbovePaise });
  // One entry per line key: loose packs merge by variant; packs in a box merge within their box only.
  const merged = new Map<string, { variantId: string; qty: number; bundleKey?: string; bundleId?: string }>();
  const boxIdOf = new Map<string, string>(); // bundleKey → bundleId (first one seen wins)
  for (const l of input) {
    const q = Math.max(0, Math.min(50, Math.floor(Number(l.qty) || 0)));
    if (!(q > 0 && typeof l.variantId === "string")) continue;
    const boxed = typeof l.bundleKey === "string" && BUNDLE_KEY_RE.test(l.bundleKey) && typeof l.bundleId === "string" && BUNDLE_ID_RE.test(l.bundleId);
    const bundleKey = boxed ? l.bundleKey! : undefined;
    if (bundleKey && !boxIdOf.has(bundleKey)) boxIdOf.set(bundleKey, l.bundleId!);
    const key = lineKey(l.variantId, bundleKey);
    const found = merged.get(key);
    if (found) found.qty = Math.min(50, found.qty + q);
    else merged.set(key, { variantId: l.variantId, qty: q, ...(bundleKey ? { bundleKey, bundleId: boxIdOf.get(bundleKey)! } : {}) });
  }
  const variantIds = [...new Set([...merged.values()].map((m) => m.variantId))];
  const now = new Date();
  const variants = await db.variant.findMany({
    // Not-yet-published / unpublished products are treated like hidden ones.
    where: { id: { in: variantIds }, isActive: true, product: visibleProductWhere(now) },
    include: { product: true, batches: { where: { expiryDate: { gt: now }, qtyOnHand: { gt: 0 }, recalledAt: null } } },
  });
  const variantById = new Map(variants.map((v) => [v.id, v]));

  const problems: string[] = [];
  const lines: PricedLine[] = [];
  // Stock is shared by every line of a variant: loose packs are served first, then boxes in cart order.
  const left = new Map(variants.map((v) => [v.id, v.batches.reduce((s, b) => s + b.qtyOnHand, 0)]));
  const granted = new Map<string, number>();
  const problemFor = new Set<string>();
  for (const [key, m] of [...merged].sort((a, b) => Number(!!a[1].bundleKey) - Number(!!b[1].bundleKey))) {
    const v = variantById.get(m.variantId);
    if (!v) continue;
    const avail = left.get(v.id) ?? 0;
    const qty = Math.min(m.qty, avail);
    left.set(v.id, avail - qty);
    granted.set(key, qty);
    if (qty < m.qty && !problemFor.has(v.id)) {
      problemFor.add(v.id);
      const total = v.batches.reduce((s, b) => s + b.qtyOnHand, 0);
      problems.push(total <= 0 ? `${v.product.name} (${v.label}) is out of stock` : `Only ${total} left of ${v.product.name} (${v.label})`);
    }
  }
  /** Boxes that lost packs (hidden, out of stock or cut back): shown as incomplete with a note. */
  const boxLost = new Set<string>();
  for (const [key, m] of merged) {
    const v = variantById.get(m.variantId);
    const qty = granted.get(key) ?? 0;
    if (m.bundleKey && (!v || qty < m.qty)) boxLost.add(m.bundleKey);
    if (!v || qty <= 0) continue;
    const available = v.batches.reduce((s, b) => s + b.qtyOnHand, 0);
    lines.push({
      key,
      ...(m.bundleKey ? { bundleKey: m.bundleKey, bundleId: m.bundleId } : {}),
      variantId: v.id,
      productId: v.productId,
      productSlug: v.product.slug,
      productName: v.product.name,
      variantLabel: v.label,
      sku: v.sku,
      hsnCode: v.product.hsnCode,
      gstRatePct: v.product.gstRatePct,
      qty,
      unitPaise: v.pricePaise,
      mrpPaise: v.mrpPaise,
      linePaise: v.pricePaise * qty,
      available,
      imageColor: v.product.imageColor,
      imageUrl: v.product.imageUrl,
      netGrams: v.netGrams,
    });
  }
  if (variants.length < variantIds.length) problems.push("Some items are no longer available and were removed");

  const subtotalPaise = lines.reduce((s, l) => s + l.linePaise, 0);
  // Parcel weight (packaging included) for weight-based delivery fees.
  const parcelGrams = lines.reduce((s, l) => s + (variantById.get(l.variantId)?.weightGrams ?? 0) * l.qty, 0);
  const mrpTotalPaise = lines.reduce((s, l) => s + l.mrpPaise * l.qty, 0);
  const categoryOf = new Map(variants.map((v) => [v.id, v.product.categoryId]));
  const tier = opts.guest ? "MEMBER" : await currentTier(opts.userId);

  // Build-your-own boxes: validated and priced here on every quote (never trusted from the browser).
  const looseLines = lines.filter((l) => !l.bundleKey);
  const boxGroups = new Map<string, { bundleId: string; lines: BoxLine[]; lostUnits: boolean }>();
  for (const [bundleKey, bundleId] of boxIdOf) boxGroups.set(bundleKey, { bundleId, lines: [], lostUnits: boxLost.has(bundleKey) });
  for (const l of lines) {
    if (!l.bundleKey) continue;
    boxGroups.get(l.bundleKey)!.lines.push({ key: l.key!, variantId: l.variantId, productId: l.productId, categoryId: categoryOf.get(l.variantId) ?? "", qty: l.qty, linePaise: l.linePaise });
  }
  const boxRun = boxGroups.size && !opts.subscriptionDiscountPct ? await evaluateCartBoxes(boxGroups, now) : { boxes: [] as QuoteBox[], perLine: {} as Record<string, number>, discountPaise: 0 };
  const boxDiscountPaise = boxRun.discountPaise;
  /** What coupons and referral codes work on: packs in boxes are left out (the box price is the deal). */
  const couponSubtotal = looseLines.reduce((s, l) => s + l.linePaise, 0);
  const boxOnlyHint = couponSubtotal < subtotalPaise ? " (packs in a box don't count)" : "";

  // Automatic offers (retail; not on subscriptions, which have their own discount). Packs in boxes are left out.
  const offersOn = !opts.subscriptionDiscountPct && looseLines.length > 0;
  const offerLines = looseLines.map((l) => ({ variantId: l.variantId, productId: l.productId, categoryId: categoryOf.get(l.variantId) ?? "", qty: l.qty, unitPaise: l.unitPaise, linePaise: l.linePaise }));
  const isFirstOrder = offersOn && !opts.guest ? await isFirstOrderFor(opts.userId) : false;
  const runOffers = async (couponApplied: boolean) =>
    offersOn ? applyOffers({ lines: offerLines, userId: opts.userId, isFirstOrder, tier, couponApplied, now }) : { result: emptyResult(), giftVariants: [] };
  const allOffers = await runOffers(false);
  let offerRun = allOffers;
  let offerNote: string | null = null;

  // Coupon
  let discountPaise = 0;
  let coupon: Quote["coupon"] = null;
  let couponError: string | null = null;
  let referral: Quote["referral"] = null;
  const subscriptionDiscountPaise = opts.subscriptionDiscountPct ? Math.floor((subtotalPaise * opts.subscriptionDiscountPct) / 100) : 0;
  discountPaise += subscriptionDiscountPaise;
  /** Coupon or referral that checked out; its amount depends on what the offers already took off. */
  let pendingCode: null | { kind: "coupon"; code: string; description: string; amount: (base: number) => number } | { kind: "referral"; code: string; referrerId: string; amount: (base: number) => number } = null;
  if (opts.couponCode) {
    const c = await db.coupon.findUnique({ where: { code: opts.couponCode.trim().toUpperCase() } });
    const ref = !c && !opts.guest ? await checkReferral(opts.couponCode, opts.userId) : null;
    if (!c && opts.guest) couponError = "This code is not valid. Referral codes need you to log in with your mobile number";
    else if (ref && "error" in ref) couponError = ref.error ?? null;
    else if (ref) {
      if (couponSubtotal < settings.referralMinOrderPaise) {
        couponError = `Referral discount needs an order of ₹${Math.ceil(settings.referralMinOrderPaise / 100)} or more${boxOnlyHint}`;
      } else {
        pendingCode = { kind: "referral", code: ref.code, referrerId: ref.referrerId, amount: (base) => Math.max(0, Math.min(settings.referralFriendDiscountPaise, base)) };
      }
    } else if (!c || !c.isActive) couponError = "This coupon code is not valid";
    else if (c.startsAt && c.startsAt > now) couponError = "This coupon is not active yet";
    else if (c.endsAt && c.endsAt < now) couponError = "This coupon has expired";
    else if (c.usageLimit != null && c.usedCount >= c.usageLimit) couponError = "This coupon has reached its usage limit";
    else if (couponSubtotal <= 0 && subtotalPaise > 0) couponError = "Coupons can't be used on packs in a box";
    else if (couponSubtotal < c.minOrderPaise)
      couponError = `Add items worth ₹${Math.ceil((c.minOrderPaise - couponSubtotal) / 100)} more to use this coupon${boxOnlyHint}`;
    else {
      pendingCode = {
        kind: "coupon", code: c.code, description: c.description,
        amount: (base) => {
          let amount = c.type === "PERCENT" ? Math.floor((base * c.value) / 100) : c.value;
          if (c.maxDiscountPaise != null) amount = Math.min(amount, c.maxDiscountPaise);
          return Math.max(0, Math.min(amount, base));
        },
      };
    }
  }

  // Offers vs coupon: offers that don't stack with coupons compete with the code; the customer gets the bigger saving.
  const base = couponSubtotal - discountPaise;
  // A free gift's price counts as a saving when comparing.
  const offerValue = (r: OfferResult) => r.valuePaise;
  if (pendingCode) {
    const stackRun = allOffers.result.applied.every((a) => a.stackWithCoupon) ? allOffers : await runOffers(true);
    const withCode = offerValue(stackRun.result) + pendingCode.amount(base - stackRun.result.discountPaise);
    const offersOnly = offerValue(allOffers.result);
    if (offersOnly > withCode) {
      offerRun = allOffers;
      const blocker = allOffers.result.applied.find((a) => !a.stackWithCoupon);
      offerNote = `${pendingCode.kind === "referral" ? "Referral" : "Coupon"} ${pendingCode.code} can't be combined with “${blocker?.label ?? "the current offer"}”. We kept the offer because it saves you more.`;
      pendingCode = null;
    } else {
      offerRun = stackRun;
      const dropped = allOffers.result.applied.find((a) => !a.stackWithCoupon && !stackRun.result.applied.some((b) => b.id === a.id));
      if (dropped) offerNote = `“${dropped.label}” can't be combined with coupons. Your code saves you more, so we applied it instead.`;
    }
  }
  const offer = offerRun.result;
  const offerDiscountPaise = offer.discountPaise; // the engine caps it at the subtotal
  discountPaise += offerDiscountPaise;
  const freeGifts: PricedLine[] = [];
  for (const g of offer.freeGifts) {
    const v = offerRun.giftVariants.find((x) => x.id === g.variantId);
    if (!v) continue;
    freeGifts.push({
      variantId: v.id, productId: v.productId, productSlug: v.product.slug, productName: v.product.name, variantLabel: v.label, sku: v.sku,
      hsnCode: v.product.hsnCode, gstRatePct: v.product.gstRatePct, qty: g.qty, unitPaise: 0, mrpPaise: v.mrpPaise, linePaise: 0,
      available: v.batches.reduce((s, b) => s + b.qtyOnHand, 0), imageColor: v.product.imageColor, imageUrl: v.product.imageUrl, netGrams: v.netGrams, isFreeGift: true,
    });
  }
  if (pendingCode) {
    const amount = pendingCode.amount(couponSubtotal - discountPaise);
    discountPaise += amount;
    if (pendingCode.kind === "referral") referral = { code: pendingCode.code, referrerId: pendingCode.referrerId, description: `₹${amount / 100} off your first order from a friend's referral` };
    else coupon = { code: pendingCode.code, description: pendingCode.description };
  }

  // Box savings: after offers and codes, which never touch packs in a box.
  discountPaise += boxDiscountPaise;

  // Store wallet: the customer's balance (shown at checkout) and whether to use it on this order.
  // Never for a guest: userId is then the account of a mobile number they typed, which may be someone else's.
  const ownerId = opts.guest ? null : opts.userId;
  const walletBal = ownerId ? await walletBalance(ownerId) : 0;
  const walletAvail = opts.useWallet ? walletBal : 0;
  const balance = ownerId ? await pointsBalance(ownerId) : 0;
  const discountBeforePrepaid = discountPaise;

  /** Everything from the pay-online discount to the total, for one payment method. */
  // Express: a paid upgrade on top of the usual charge, where the address's shipping rule offers it.
  const express = !!opts.express && !opts.localDelivery && !!terms.express && lines.length > 0;
  const priceFor = (method: "ONLINE" | "COD" | undefined) => {
    // Pay-online discount (store setting; checkout only).
    const prepaidOfferPaise = opts.prepaidDiscount ? Math.max(0, Math.min(settings.prepaidDiscountPaise, subtotalPaise - discountBeforePrepaid)) : 0;
    const prepaidDiscountPaise = method === "ONLINE" ? prepaidOfferPaise : 0;
    const discount = discountBeforePrepaid + prepaidDiscountPaise;

    // Loyalty points: 1 point = ₹1, capped at a share of the order.
    const maxRedeemable = Math.min(balance, Math.floor(((subtotalPaise - discount) * settings.loyaltyMaxRedeemPct) / 100 / 100));
    let redeemed = Math.max(0, Math.min(Math.floor(opts.redeemPoints ?? 0), maxRedeemable));
    if (redeemed < settings.loyaltyMinRedeemPoints) redeemed = 0;
    const pointsValuePaise = redeemed * 100;

    const afterDiscount = subtotalPaise - discount - pointsValuePaise;
    // Free-shipping threshold depends on the customer's loyalty tier (Gold lower, Platinum always free).
    // A location rule replaces the usual threshold; the tier benefit then applies to that threshold.
    const freeShippingAbovePaise = tierFreeShippingAbove(tier, { ...settings, freeShippingAbovePaise: opts.localDelivery ? settings.freeShippingAbovePaise : terms.freeAbovePaise });
    const deliveryFeePaise = opts.localDelivery ? Math.max(0, settings.localDeliveryFeePaise) : weightedFee(terms.feePaise, parcelGrams, { slabGrams: settings.shippingSlabGrams, perSlabPaise: settings.shippingPerSlabPaise });
    // The express fee is still charged when standard delivery is free.
    const shippingPaise = (lines.length === 0 || afterDiscount >= freeShippingAbovePaise ? 0 : deliveryFeePaise) + (express ? terms.express!.feePaise : 0);
    // Gift wrap: a flat fee, never discounted, not counted towards free shipping.
    const giftWrap = !!opts.giftWrap && settings.giftWrapEnabled > 0 && lines.length > 0;
    const giftWrapPaise = giftWrap ? Math.max(0, settings.giftWrapPaise) : 0;
    // COD limit is checked on what the customer would pay in cash (COD fee included, wallet money used taken off).
    const codTotal = afterDiscount + shippingPaise + giftWrapPaise + settings.codFeePaise;
    const codAllowed = (opts.codAllowedForPincode ?? true) && !terms.codOff && codTotal - Math.min(walletAvail, codTotal) <= settings.codMaxOrderPaise;
    const codFeePaise = method === "COD" && codAllowed ? settings.codFeePaise : 0;
    const totalPaise = afterDiscount + shippingPaise + codFeePaise + giftWrapPaise;
    return { prepaidOfferPaise, prepaidDiscountPaise, discount, maxRedeemable, redeemed, pointsValuePaise, freeShippingAbovePaise, shippingPaise, giftWrap, giftWrapPaise, codAllowed, codFeePaise, totalPaise };
  };

  let p = priceFor(opts.paymentMethod);
  // A wallet that pays for everything makes this a prepaid order: no COD fee, and the pay-online discount applies.
  if (walletAvail > 0 && opts.paymentMethod === "COD") {
    const prepaid = priceFor("ONLINE");
    if (walletAvail >= prepaid.totalPaise) p = { ...prepaid, codAllowed: p.codAllowed };
  }
  const { prepaidOfferPaise, prepaidDiscountPaise, maxRedeemable, redeemed, pointsValuePaise, freeShippingAbovePaise, shippingPaise, giftWrap, giftWrapPaise, codAllowed, codFeePaise, totalPaise } = p;
  discountPaise = p.discount;
  const walletUsedPaise = Math.max(0, Math.min(walletAvail, totalPaise));
  const wallet = { balance: walletBal, usedPaise: walletUsedPaise, coversAll: totalPaise > 0 && walletUsedPaise >= totalPaise };

  // GST is included in prices. Offer discounts stay on their lines; the rest is spread in proportion.
  let taxPaise = 0;
  const lineDiscount = { ...(offerDiscountPaise ? offer.perLineDiscount : {}), ...boxRun.perLine };
  const nets = netLineAmounts(lines.map((l) => ({ key: l.key ?? l.variantId, linePaise: l.linePaise })), lineDiscount, discountPaise - offerDiscountPaise - boxDiscountPaise + pointsValuePaise);
  lines.forEach((l, i) => { taxPaise += inclusiveTax(nets[i], l.gstRatePct); });
  taxPaise += inclusiveTax(shippingPaise + codFeePaise, settings.shippingGstPct);
  // Same rate as shipping, as its own line (mirrors orderTaxLines in ./tax so invoices agree to the paisa).
  taxPaise += inclusiveTax(giftWrapPaise, settings.shippingGstPct);

  return {
    lines,
    subtotalPaise,
    mrpTotalPaise,
    discountPaise,
    coupon,
    couponError,
    minOrderPaise: Math.max(0, settings.minOrderPaise),
    referral,
    subscriptionDiscountPaise,
    prepaidDiscountPaise,
    prepaidOfferPaise,
    points: { balance, maxRedeemable, redeemed, valuePaise: pointsValuePaise, minRedeem: settings.loyaltyMinRedeemPoints },
    shippingPaise,
    codFeePaise,
    giftWrap,
    giftWrapPaise,
    totalPaise,
    taxPaise,
    freeShippingAbovePaise,
    codAllowed,
    problems,
    offerDiscountPaise,
    offersApplied: offer.applied.map(({ id, name, label, type, discountPaise: d, lines: l, giftVariantId, units }) => ({ id, name, label, type, discountPaise: d, lines: l, ...(giftVariantId ? { giftVariantId } : {}), ...(units != null ? { units } : {}) })),
    freeGifts,
    offerNudges: offer.nudges.slice(0, 3),
    offerNote,
    wallet,
    payablePaise: totalPaise - walletUsedPaise,
    localDelivery: !!opts.localDelivery,
    shippingRule: terms.ruleName,
    expressOffer: opts.localDelivery ? null : terms.express,
    express,
    parcelGrams,
    boxes: boxRun.boxes,
    boxDiscountPaise,
  };
}
