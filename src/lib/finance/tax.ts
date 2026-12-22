import { inclusiveTax, netLineAmounts } from "@/lib/catalog/pricing";
import { parseOffersApplied } from "@/lib/marketing/offers";

/**
 * GST breakdown of one order, line by line. Used by the tax invoice and by the GST reports,
 * so both always show the same figures.
 *
 * Prices are GST-inclusive. Coupon/referral/subscription discounts and redeemed points are
 * spread across product lines in proportion to their value (the same way checkout priced the
 * order). Shipping and COD charges form one extra line under HSN/SAC 996812; gift wrapping, when
 * charged, is another line at the same GST rate.
 *
 * Automatic offers stay on the lines they were given on (Order.offersApplied keeps the split per
 * pack), and the other reductions are spread over what is left. Build-your-own box savings are
 * stored the same way (offersApplied entries of type "BOX", keyed by variant + box; see ./bundles). Free-gift lines are at ₹0, so no GST.
 */

export const SHIPPING_SAC = "996812";
/** Gift wrapping is charged like shipping (same GST rate) on its own line. TODO(verify): SAC with the accountant. */
export const GIFT_WRAP_SAC = "998599";

export type TaxLine = {
  key: string;
  description: string;
  variantLabel: string;
  sku: string;
  hsn: string;
  rate: number;
  qty: number;
  /** Amount charged for the line after discounts, GST included. */
  gross: number;
  taxable: number;
  tax: number;
  cgst: number;
  sgst: number;
  igst: number;
  batches: string;
};

type OrderLike = {
  shipState: string;
  subtotalPaise: number;
  discountPaise: number;
  pointsValuePaise: number;
  shippingPaise: number;
  codFeePaise: number;
  /** Gift wrap fee (GST at the shipping rate). Optional for callers that don't load it. */
  giftWrapPaise?: number;
  /** Automatic offers: part of discountPaise, with the per-line split in offersApplied (JSON). */
  offerDiscountPaise?: number;
  offersApplied?: string | null;
  items: {
    id: string;
    productName: string;
    variantLabel: string;
    sku: string;
    hsnCode: string;
    gstRatePct: number;
    qty: number;
    linePaise: number;
    variantId?: string;
    isFreeGift?: boolean;
    /** Build-your-own box this pack was sold in: its discount split is keyed `${variantId}#${bundleKey}`. */
    bundleKey?: string | null;
    allocations?: { batch: { batchNo: string } }[];
  }[];
};

export const homeState = () => process.env.STORE_STATE || "Tamil Nadu";
export const isIntraState = (shipState: string) => shipState.trim().toLowerCase() === homeState().toLowerCase();

function split(tax: number, intra: boolean) {
  if (!intra) return { cgst: 0, sgst: 0, igst: tax };
  const cgst = Math.floor(tax / 2);
  return { cgst, sgst: tax - cgst, igst: 0 };
}

export function orderTaxLines(order: OrderLike, shippingGstPct: number) {
  const intra = isIntraState(order.shipState);
  const nets = itemNetAmounts(order);
  const lines: TaxLine[] = order.items.map((i, idx) => {
    const gross = nets[idx];
    const tax = inclusiveTax(gross, i.gstRatePct);
    return {
      key: i.id, description: i.productName, variantLabel: i.variantLabel, sku: i.sku, hsn: i.hsnCode, rate: i.gstRatePct,
      qty: i.qty, gross, tax, taxable: gross - tax, ...split(tax, intra),
      batches: (i.allocations ?? []).map((a) => a.batch.batchNo).join(", "),
    };
  });
  const charges = order.shippingPaise + order.codFeePaise;
  if (charges > 0) {
    const tax = inclusiveTax(charges, shippingGstPct);
    lines.push({
      key: "shipping", description: order.codFeePaise ? "Shipping & COD charges" : "Shipping charges", variantLabel: "", sku: "",
      hsn: SHIPPING_SAC, rate: shippingGstPct, qty: 1, gross: charges, tax, taxable: charges - tax, ...split(tax, intra), batches: "",
    });
  }
  const wrap = order.giftWrapPaise ?? 0;
  if (wrap > 0) {
    const tax = inclusiveTax(wrap, shippingGstPct);
    lines.push({
      key: "giftwrap", description: "Gift wrapping", variantLabel: "", sku: "",
      hsn: GIFT_WRAP_SAC, rate: shippingGstPct, qty: 1, gross: wrap, tax, taxable: wrap - tax, ...split(tax, intra), batches: "",
    });
  }
  const sum = (k: "gross" | "taxable" | "tax" | "cgst" | "sgst" | "igst") => lines.reduce((s, l) => s + l[k], 0);
  return {
    intra,
    lines,
    totals: { gross: sum("gross"), taxable: sum("taxable"), tax: sum("tax"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst") },
  };
}

/**
 * Each item's amount after discounts (GST inclusive), the same split checkout used.
 * Offer discounts go to the packs they were given on; if the stored split is missing or doesn't add
 * up, the offer discount is spread in proportion like any other discount.
 */
export function itemNetAmounts(order: Pick<OrderLike, "discountPaise" | "pointsValuePaise" | "offerDiscountPaise" | "offersApplied" | "items">) {
  const offerTotal = Math.max(0, order.offerDiscountPaise ?? 0);
  const byVariant: Record<string, number> = {};
  for (const o of parseOffersApplied(order.offersApplied)) for (const [k, v] of Object.entries(o.lines)) byVariant[k] = (byVariant[k] ?? 0) + v;
  const keyOf = (i: OrderLike["items"][number]) => (i.isFreeGift ? `gift:${i.id}` : i.variantId ? (i.bundleKey ? `${i.variantId}#${i.bundleKey}` : i.variantId) : i.id);
  const paid = order.items.filter((i) => !i.isFreeGift);
  const mapped = paid.reduce((s, i) => s + (i.variantId ? Math.min(i.linePaise, byVariant[keyOf(i)] ?? 0) : 0), 0);
  const useSplit = offerTotal > 0 && mapped === offerTotal;
  return netLineAmounts(
    order.items.map((i) => ({ key: keyOf(i), linePaise: i.linePaise })),
    useSplit ? byVariant : {},
    order.discountPaise - (useSplit ? offerTotal : 0) + order.pointsValuePaise,
  );
}
