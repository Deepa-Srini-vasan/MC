/** Browser-safe offer constants and wording (no database imports), shared by the engine and the admin form. */

export const OFFER_TYPES = ["BUY_X_GET_Y", "BUNDLE_PRICE", "PRODUCT_PERCENT", "CART_PERCENT", "CART_FLAT", "FREE_GIFT"] as const;
export type OfferType = (typeof OFFER_TYPES)[number];
export const OFFER_TYPE_LABEL: Record<OfferType, string> = {
  BUY_X_GET_Y: "Buy X get Y free",
  BUNDLE_PRICE: "N for ₹X (fixed price)",
  PRODUCT_PERCENT: "% off products",
  CART_PERCENT: "% off the cart",
  CART_FLAT: "₹ off the cart",
  FREE_GIFT: "Free gift",
};
export const APPLIES_TO = ["ALL", "CATEGORY", "PRODUCT", "VARIANT"] as const;

type RuleFields = {
  value: number; maxDiscountPaise: number | null; minCartPaise: number; appliesTo: string; buyQty: number; getQty: number;
  stackWithCoupon: boolean; firstOrderOnly: boolean; tiers: string;
};

const ids = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

/** Plain-English sentence for a rule (admin preview). */
export function describeOffer(o: Partial<RuleFields> & { type: string }, names: { target?: string; gift?: string } = {}) {
  const r = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  const on = o.appliesTo && o.appliesTo !== "ALL" ? ` on ${names.target || "the chosen items"}` : "";
  const scope = o.appliesTo && o.appliesTo !== "ALL" ? names.target || "the chosen items" : "the cart";
  const min = o.minCartPaise ? ` when ${o.appliesTo && o.appliesTo !== "ALL" ? `${scope} add up to` : "the cart reaches"} ${r(o.minCartPaise)}` : "";
  const cap = o.maxDiscountPaise != null ? ` (up to ${r(o.maxDiscountPaise)})` : "";
  let s: string;
  switch (o.type) {
    case "BUY_X_GET_Y": s = `Buy ${o.buyQty || "?"}, get ${o.getQty || "?"} free${on} — the cheapest units are free, repeats for every ${(o.buyQty || 0) + (o.getQty || 0) || "?"} units`; break;
    case "BUNDLE_PRICE": s = `Any ${o.buyQty || "?"} for ${r(o.value ?? 0)}${on} — mixed packs count together; repeats for every ${o.buyQty || "?"} units (the dearest units are grouped first, so customers save the most)`; break;
    case "PRODUCT_PERCENT": s = `${o.value ?? 0}% off${on || " every product"}${cap}`; break;
    case "CART_PERCENT": s = `${o.value ?? 0}% off ${scope}${cap}`; break;
    case "CART_FLAT": s = `${r(o.value ?? 0)} off ${scope}`; break;
    case "FREE_GIFT": s = `Free ${names.gift || "gift"} (1 pack) added${o.appliesTo && o.appliesTo !== "ALL" ? ` for orders with ${scope}` : ""}`; break;
    default: s = "Choose an offer type";
  }
  const who: string[] = [];
  if (o.firstOrderOnly) who.push("first orders only");
  const t = ids(o.tiers ?? "");
  if (t.length) who.push(`${t.map((x) => x[0] + x.slice(1).toLowerCase()).join("/")} members only`);
  if (o.stackWithCoupon === false) who.push("not with coupons");
  return `${s}${min}${who.length ? ` · ${who.join(" · ")}` : ""}.`;
}
