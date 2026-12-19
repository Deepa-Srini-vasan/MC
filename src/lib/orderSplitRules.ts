/**
 * Order split and merge rules (pure; tested in orderSplit.test.ts). The database work is in orderSplit.ts.
 *
 * Split: some items of a confirmed, unshipped order move to a new order (e.g. one part ships now, the rest
 * later). Business orders can be split too (part shipments, QA-133) when on credit with nothing paid yet, or
 * fully paid; the new order keeps the business, PO number, credit due date and e-way bill flag. Each item keeps its after-discount amount, so the two totals add up to the original.
 * Shipping, COD and gift-wrap charges stay on the original order. A prepaid order's payment is shared in
 * proportion; both orders refund against the same payment.
 *
 * Merge: unpaid cash-on-delivery orders of one customer to the same address become one order (one parcel).
 * The oldest order keeps its number and gets everything; the others are closed as "cancelled: merged".
 * Staff can waive the extra shipping and COD fees, keeping only the highest of each.
 */

export const SPLITTABLE_STATUSES = ["CONFIRMED"];
export const MERGEABLE_STATUSES = ["CONFIRMED", "COD_CONFIRM"];

export type OrderForRules = {
  number: string;
  userId: string;
  status: string;
  channel: string;
  paymentMethod: string;
  paymentStatus: string;
  deliveryMode: string;
  awb: string | null;
  shipmentId: string | null;
  codAdvancePaise: number;
  advancePaise?: number; // B2B part advance
  refundedPaise: number;
  giftWrap: boolean;
  totalPaise: number;
  amountPaidPaise: number;
  shipName: string; shipPhone: string; shipLine1: string; shipLine2: string | null; shipCity: string; shipState: string; shipPincode: string;
  returns: number;
  creditNotes: number;
  affiliate: boolean;
};

function common(o: OrderForRules, action: "split" | "merge"): string | null {
  if (o.channel !== "RETAIL" && action === "merge") return `${o.number} is a business order; merge isn't available for those`;
  if (o.deliveryMode !== "COURIER") return `${o.number} is a local delivery with a booked slot`;
  if (o.awb || o.shipmentId) return `${o.number} already has a shipment booked; cancel the shipment first`;
  if (o.codAdvancePaise > 0) return `${o.number} has a COD advance`;
  if (o.refundedPaise > 0 || o.returns > 0 || o.creditNotes > 0) return `${o.number} has refunds, returns or credit notes`;
  return null;
}

export function splitProblem(o: OrderForRules): string | null {
  if (!SPLITTABLE_STATUSES.includes(o.status)) return `${o.number} must be confirmed and not yet packed to split it`;
  const c = common(o, "split");
  if (c) return c;
  const prepaid = o.paymentStatus === "PAID" && o.amountPaidPaise >= o.totalPaise;
  if (o.channel === "B2B") {
    const credit = o.paymentStatus === "CREDIT_DUE" && o.amountPaidPaise === 0 && !(o.advancePaise ?? 0);
    if (!prepaid && !credit) {
      // Nothing received yet (e.g. waiting for a bank transfer): splitting would leave the buyer two amounts for one transfer.
      if (o.amountPaidPaise === 0 && !(o.advancePaise ?? 0)) return `${o.number} is waiting for payment. Split it once the payment is received (or if it is on credit)`;
      return `${o.number} has part payments recorded. Split a business order before recording payments, or once it is fully paid`;
    }
    return null;
  }
  const cod = o.paymentMethod === "COD" && o.paymentStatus === "COD_DUE";
  if (!prepaid && !cod) return `${o.number} must be fully paid, or cash on delivery`;
  return null;
}

export function mergeProblem(orders: OrderForRules[]): string | null {
  if (orders.length < 2) return "Choose at least two orders to merge";
  if (orders.length > 10) return "Merge at most 10 orders at a time";
  const [first] = orders;
  const addr = (o: OrderForRules) => [o.shipName, o.shipPhone, o.shipLine1, o.shipLine2 ?? "", o.shipCity, o.shipState, o.shipPincode].map((s) => s.trim().toLowerCase()).join("|");
  for (const o of orders) {
    if (!MERGEABLE_STATUSES.includes(o.status)) return `${o.number} must be confirmed (or awaiting COD confirmation) and not yet packed`;
    const c = common(o, "merge");
    if (c) return c;
    if (o.paymentMethod !== "COD" || o.paymentStatus !== "COD_DUE") return `${o.number} isn't an unpaid cash-on-delivery order. Paid orders can't be merged: each payment must stay refundable on its own order.`;
    if (o.giftWrap) return `${o.number} is gift-wrapped`;
    if (o.affiliate) return `${o.number} earned a partner commission`;
    if (o.userId !== first.userId) return "All orders must belong to the same customer";
    if (o.status !== first.status) return "All orders must have the same status (all confirmed, or all awaiting COD confirmation)";
    if (addr(o) !== addr(first)) return `${o.number} goes to a different address or phone`;
  }
  return null;
}

/** A line to split: how many of its units move, out of how many. */
export type SplitPick = { itemId: string; qty: number; moveQty: number; unitPaise: number; linePaise: number; isFreeGift: boolean; bundleKey: string | null };

export function splitPickProblem(picks: SplitPick[]): string | null {
  const moving = picks.filter((p) => p.moveQty > 0);
  if (!moving.length) return "Choose at least one item to move";
  for (const p of picks) {
    if (!Number.isInteger(p.moveQty) || p.moveQty < 0 || p.moveQty > p.qty) return "Quantities to move must be whole numbers, up to what was ordered";
    if (p.moveQty > 0 && p.isFreeGift) return "Free gifts stay with the original order";
    if (p.moveQty > 0 && p.bundleKey) return "Items bought as part of a box stay together with the original order";
  }
  const left = picks.reduce((s, p) => s + (p.isFreeGift ? 0 : p.qty - p.moveQty), 0);
  if (left === 0) return "Leave at least one paid item on the original order";
  return null;
}

/** Amount (GST inclusive) of the moved units of a line: unit price × units, the rest stays (keeps rounding on the original). */
export const movedLinePaise = (p: Pick<SplitPick, "qty" | "moveQty" | "unitPaise" | "linePaise">) =>
  p.moveQty === p.qty ? p.linePaise : Math.min(p.linePaise, p.unitPaise * p.moveQty);

/** The after-discount amount of the moved part of a line, from the line's after-discount amount. */
export const movedNet = (net: number, linePaise: number, movedLine: number) => (linePaise > 0 ? Math.round((net * movedLine) / linePaise) : 0);

type Money = { totalPaise: number; amountPaidPaise: number; walletPaise: number; paid: boolean };

/**
 * Money for the new order and what's left on the original, given the moved lines' amounts before and
 * after discounts. The new order has no charges; its discount is the difference; payments split in proportion.
 */
export function splitMoney(o: Money, moved: { subtotal: number; net: number }) {
  const childTotal = moved.net;
  const childDiscount = moved.subtotal - moved.net;
  const share = (x: number) => (o.totalPaise > 0 ? Math.round((x * childTotal) / o.totalPaise) : 0);
  const childPaid = o.paid ? childTotal : Math.min(childTotal, share(o.amountPaidPaise));
  const childWallet = Math.min(childPaid, share(o.walletPaise));
  return {
    child: { subtotalPaise: moved.subtotal, discountPaise: childDiscount, totalPaise: childTotal, amountPaidPaise: childPaid, walletPaise: childWallet },
    parent: { totalPaise: o.totalPaise - childTotal, amountPaidPaise: o.amountPaidPaise - childPaid, walletPaise: o.walletPaise - childWallet },
  };
}

type MergeMoney = {
  subtotalPaise: number; discountPaise: number; shippingPaise: number; codFeePaise: number; totalPaise: number;
  amountPaidPaise: number; walletPaise: number; pointsRedeemed: number; pointsValuePaise: number; offerDiscountPaise: number;
};

/** Sums the orders; with `waive`, only the highest shipping and COD fee are kept (the total drops by the rest). */
export function mergeMoney(orders: MergeMoney[], waive: boolean) {
  const sum = (k: keyof MergeMoney) => orders.reduce((s, o) => s + o[k], 0);
  const shipping = waive ? Math.max(...orders.map((o) => o.shippingPaise)) : sum("shippingPaise");
  const codFee = waive ? Math.max(...orders.map((o) => o.codFeePaise)) : sum("codFeePaise");
  const waived = sum("shippingPaise") - shipping + sum("codFeePaise") - codFee;
  return {
    subtotalPaise: sum("subtotalPaise"), discountPaise: sum("discountPaise"), shippingPaise: shipping, codFeePaise: codFee,
    totalPaise: sum("totalPaise") - waived, amountPaidPaise: sum("amountPaidPaise"), walletPaise: sum("walletPaise"),
    pointsRedeemed: sum("pointsRedeemed"), pointsValuePaise: sum("pointsValuePaise"), offerDiscountPaise: sum("offerDiscountPaise"),
    waivedPaise: waived,
  };
}
