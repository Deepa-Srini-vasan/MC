import { itemNetAmounts } from "@/lib/finance/tax";
import { emitOrderEvent } from "@/lib/messaging/webhooks";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { notify } from "@/lib/messaging/notify";
import { allocateFefo, NEXT_STATUSES } from "@/lib/orders/orders";
import { siteUrl } from "@/lib/core/site";
import { visibleProductWhere } from "@/lib/catalog/catalog";

/**
 * Returns, exchanges and replacements: the policy (who can return what, when, and for how much)
 * and the state changes that touch stock, orders and the return itself.
 * Staff screens: src/app/admin/(panel)/returns, actions in src/app/admin/returnActions.ts.
 * Customer: src/app/(store)/order/[number]/return and src/app/api/returns.
 */

type Tx = Prisma.TransactionClient;

/* ---------------- Policy ---------------- */

export const RETURN_TYPES = ["RETURN", "REPLACEMENT", "EXCHANGE"] as const;
export type ReturnType = (typeof RETURN_TYPES)[number];
export const RETURN_REASONS = ["DAMAGED", "WRONG_ITEM", "MISSING_ITEM", "EXPIRED", "QUALITY", "CHANGED_MIND", "OTHER"] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

export const RETURN_TYPE_LABEL: Record<string, string> = {
  RETURN: "Refund",
  REPLACEMENT: "Replacement",
  EXCHANGE: "Exchange",
};

export const RETURN_REASON_LABEL: Record<string, string> = {
  DAMAGED: "Arrived damaged or leaking",
  WRONG_ITEM: "Wrong item sent",
  MISSING_ITEM: "Item missing from the parcel",
  EXPIRED: "Expired or close to expiry",
  QUALITY: "Quality problem (taste, smell, insects)",
  CHANGED_MIND: "Changed my mind (unopened only)",
  OTHER: "Something else",
};

export const RETURN_STATUS_LABEL: Record<string, string> = {
  REQUESTED: "Requested",
  APPROVED: "Approved",
  REJECTED: "Not approved",
  PICKUP_SCHEDULED: "Pickup scheduled",
  PICKED_UP: "Picked up",
  RECEIVED: "Received at warehouse",
  REFUNDED: "Refunded",
  REPLACED: "Replacement sent",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};

export const RESOLUTION_LABEL: Record<string, string> = {
  REFUND_SOURCE: "Refund to original payment",
  REFUND_BANK: "Refund to UPI / bank",
  WALLET: "Store wallet",
  POINTS: "Club points",
  REPLACEMENT: "Replacement / exchange order",
};

/** Waiting on staff or the courier. Counts toward the per-order limit. */
export const OPEN_STATUSES = ["REQUESTED", "APPROVED", "PICKUP_SCHEDULED", "PICKED_UP", "RECEIVED"];
/** Approved and not yet resolved: the order shows "Return requested" while any of these exist. */
export const ACTIVE_STATUSES = ["APPROVED", "PICKUP_SCHEDULED", "PICKED_UP", "RECEIVED"];
/** Requests that never claimed any items (their quantities can be asked for again). */
export const VOID_STATUSES = ["REJECTED", "CANCELLED"];

/** Days after delivery that a request can be raised, per reason (2 = the 48-hour window in the returns policy). */
export const RETURN_WINDOW_DAYS: Record<ReturnReason, number> = {
  DAMAGED: 2,
  WRONG_ITEM: 2,
  MISSING_ITEM: 2,
  EXPIRED: 2,
  QUALITY: 2,
  CHANGED_MIND: 2,
  OTHER: 2,
};

/** Reasons that are our fault (we pay for the pickup; shipping is refunded when the whole order comes back). */
export const OUR_FAULT: ReturnReason[] = ["DAMAGED", "WRONG_ITEM", "MISSING_ITEM", "EXPIRED", "QUALITY"];
export const PHOTO_REQUIRED: ReturnReason[] = ["DAMAGED", "WRONG_ITEM", "EXPIRED", "QUALITY"];
export const MAX_PHOTOS = 4;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_OPEN_PER_ORDER = 3;
/** Damaged/expired food below this value is usually not worth collecting: suggest "keep it, no pickup". */
export const NO_PICKUP_BELOW_PAISE = 300_00;
/** Pickup charge kept from change-of-mind refunds (the customer pays for the pickup). */
export const CHANGED_MIND_PICKUP_FEE_PAISE = 60_00;
/** Extra value when the customer takes Club points instead of money (1 point = ₹1). */
export const POINTS_BONUS_PCT = 10;
/** An exchange may pick a pack costing between this share of the original price and the same price. */
export const EXCHANGE_MIN_PRICE_PCT = 60;
/** Flag a customer with more than this many requests in 90 days. */
export const FREQUENT_RETURNER = 2;

/** Which request types each reason allows. */
export function typesFor(reason: ReturnReason): ReturnType[] {
  if (reason === "MISSING_ITEM") return ["RETURN", "REPLACEMENT"];
  if (reason === "CHANGED_MIND") return ["RETURN", "EXCHANGE"];
  return ["RETURN", "REPLACEMENT", "EXCHANGE"];
}

export const UPI_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

export const pointsFor = (refundPaise: number) => Math.floor((refundPaise / 100) * (1 + POINTS_BONUS_PCT / 100));

const DAY = 86_400_000;

/* ---------------- Eligibility ---------------- */

type OrderForPolicy = {
  id: string;
  status: string;
  channel: string;
  deliveredAt: Date | null;
  replacesReturnId?: string | null;
  subtotalPaise: number;
  discountPaise: number;
  pointsValuePaise: number;
  pointsRedeemed: number;
  shippingPaise: number;
  /** Automatic offers on specific packs (part of discountPaise), so their discount comes off only those packs. */
  offerDiscountPaise?: number;
  offersApplied?: string | null;
  items: { id: string; qty: number; unitPaise: number; linePaise: number; variantId: string; productName: string; variantLabel: string; isFreeGift?: boolean; bundleKey?: string | null }[];
};

/** When the order was delivered: the courier's delivery time, else the DELIVERED status event. */
export async function deliveredOn(order: { id: string; deliveredAt: Date | null }, tx: Tx | typeof db = db) {
  if (order.deliveredAt) return order.deliveredAt;
  const ev = await tx.orderEvent.findFirst({ where: { orderId: order.id, status: "DELIVERED" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  return ev?.createdAt ?? null;
}

/** Quantity of each order line already claimed by requests that weren't rejected or cancelled. */
export async function claimedQty(orderId: string, tx: Tx | typeof db = db, excludeReturnId?: string, onlyType?: ReturnType) {
  const rows = await tx.returnItem.findMany({
    where: { request: { orderId, status: { notIn: VOID_STATUSES }, ...(excludeReturnId ? { id: { not: excludeReturnId } } : {}), ...(onlyType ? { type: onlyType } : {}) } },
    select: { orderItemId: true, qty: true },
  });
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.orderItemId, (m.get(r.orderItemId) ?? 0) + r.qty);
  return m;
}

export type Eligibility = {
  ok: boolean;
  /** Plain-English reason when not ok. */
  why: string | null;
  deliveredAt: Date | null;
  /** Last moment a request can be raised (same for every reason today). */
  windowEndsAt: Date | null;
  openCount: number;
  /** Quantity still returnable per order line. */
  remaining: Map<string, number>;
};

/** Can the customer raise a (new) request on this order right now? */
export async function returnEligibility(order: OrderForPolicy, now = new Date()): Promise<Eligibility> {
  const deliveredAt = await deliveredOn(order);
  const claimed = await claimedQty(order.id);
  const remaining = new Map(order.items.map((i) => [i.id, Math.max(0, i.qty - (claimed.get(i.id) ?? 0))]));
  const openCount = await db.returnRequest.count({ where: { orderId: order.id, status: { in: OPEN_STATUSES } } });
  const windowDays = Math.max(...Object.values(RETURN_WINDOW_DAYS));
  const windowEndsAt = deliveredAt ? new Date(+deliveredAt + windowDays * DAY) : null;
  const base = { deliveredAt, windowEndsAt, openCount, remaining };
  // A delivered order shows "Return requested" while an earlier request is in progress; more items may still be asked for.
  if (!["DELIVERED", "RETURN_REQUESTED"].includes(order.status)) return { ...base, ok: false, why: "Returns open once your order has been delivered." };
  if (order.channel !== "RETAIL") return { ...base, ok: false, why: "Business orders are handled by your account manager. Please contact us." };
  if (!deliveredAt) return { ...base, ok: false, why: "We couldn't find the delivery date for this order. Please contact us." };
  if (windowEndsAt && now > windowEndsAt) return { ...base, ok: false, why: `Returns for this order closed on ${windowEndsAt.toLocaleDateString("en-IN", { dateStyle: "medium" })} (${windowDays} days after delivery).` };
  if (openCount >= MAX_OPEN_PER_ORDER) return { ...base, ok: false, why: `You already have ${openCount} requests open on this order. We'll sort those first.` };
  if ([...remaining.values()].every((q) => q === 0)) return { ...base, ok: false, why: "Every item on this order is already part of a return request." };
  return { ...base, ok: true, why: null };
}

/* ---------------- Refund amount ---------------- */

export type RefundBreakdown = {
  goodsPaise: number;
  discountSharePaise: number;
  shippingPaise: number;
  pickupFeePaise: number;
  /** Money (or points-equivalent) to give back. */
  refundPaise: number;
  /** Club points the customer used on the order, returned in proportion (as points, not money). */
  pointsBack: number;
  wholeOrder: boolean;
};

/**
 * Refund for the chosen lines: unit price × qty, less the lines' share of the order discount
 * (coupon and points used). Shipping is refunded only when the whole order comes back through our fault.
 * Change-of-mind refunds keep the pickup charge.
 * `alreadyClaimed` is quantity per line in earlier (non-void) requests, to decide "whole order".
 */
export function refundFor(
  order: Pick<OrderForPolicy, "subtotalPaise" | "discountPaise" | "pointsValuePaise" | "pointsRedeemed" | "shippingPaise" | "items" | "offerDiscountPaise" | "offersApplied">,
  lines: { orderItemId: string; qty: number }[],
  reason: string,
  alreadyClaimed: Map<string, number> = new Map(),
): RefundBreakdown {
  // Each line's amount after discounts, split exactly as on the invoice: an offer on one pack comes off that
  // pack only, the coupon and points in proportion. The refund is that net amount for the units coming back.
  const nets = itemNetAmounts({ ...order, items: order.items.map((i) => ({ ...i, sku: "", hsnCode: "", gstRatePct: 0 })) });
  let goods = 0, net = 0;
  for (const l of lines) {
    const idx = order.items.findIndex((i) => i.id === l.orderItemId);
    if (idx < 0) continue;
    const item = order.items[idx];
    goods += item.unitPaise * l.qty;
    net += item.qty > 0 ? Math.round((Math.max(0, nets[idx]) * Math.min(l.qty, item.qty)) / item.qty) : 0;
  }
  const sub = Math.max(1, order.subtotalPaise);
  const share = Math.min(goods, Math.max(0, goods - net));
  const pointsBack = order.pointsRedeemed > 0 ? Math.floor((order.pointsRedeemed * goods) / sub) : 0;
  const wholeOrder = order.items.every((i) => {
    const now = lines.filter((l) => l.orderItemId === i.id).reduce((s, l) => s + l.qty, 0);
    return (alreadyClaimed.get(i.id) ?? 0) + now >= i.qty;
  });
  const shipping = wholeOrder && (OUR_FAULT as string[]).includes(reason) ? order.shippingPaise : 0;
  const pickupFee = reason === "CHANGED_MIND" ? Math.min(CHANGED_MIND_PICKUP_FEE_PAISE, goods - share) : 0;
  return {
    goodsPaise: goods,
    discountSharePaise: share,
    shippingPaise: shipping,
    pickupFeePaise: pickupFee,
    refundPaise: Math.max(0, goods - share + shipping - pickupFee),
    pointsBack,
    wholeOrder,
  };
}

/** Short money format for explanations (₹1,234.50). */
const inr = (p: number) => "₹" + (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * What the policy allows to refund for a request right now (money, or the base for points), with an explanation.
 * For an exchange already sent: the price difference when the new pack was cheaper (once).
 */
export async function refundLimit(r: {
  id: string; orderId: string; status: string; type: string; reason: string; refundPaise: number;
  items: { orderItemId: string; qty: number; exchangeVariantId: string | null }[];
  order: Pick<OrderForPolicy, "subtotalPaise" | "discountPaise" | "pointsValuePaise" | "pointsRedeemed" | "shippingPaise" | "items">;
}): Promise<{ max: number; why: string; pointsBack: number; shipping?: boolean }> {
  if (r.status === "REPLACED" && r.type === "EXCHANGE") {
    if (r.refundPaise > 0) return { max: 0, why: "the exchange difference was already refunded", pointsBack: 0 };
    const ids = r.items.map((i) => i.exchangeVariantId).filter((x): x is string => !!x);
    const vs = await db.variant.findMany({ where: { id: { in: ids } }, select: { id: true, pricePaise: true } });
    let diff = 0;
    for (const it of r.items) {
      const oi = r.order.items.find((i) => i.id === it.orderItemId);
      const v = vs.find((x) => x.id === it.exchangeVariantId);
      if (oi && v) diff += Math.max(0, oi.unitPaise - v.pricePaise) * it.qty;
    }
    return { max: diff, why: "price difference between the original and the cheaper exchanged pack", pointsBack: 0 };
  }
  const b = refundFor(r.order, r.items, r.reason, await claimedQty(r.orderId, db, r.id, "RETURN"));
  const parts = [`items ${inr(b.goodsPaise)}`];
  if (b.discountSharePaise) parts.push(`less discount share ${inr(b.discountSharePaise)}`);
  if (b.shippingPaise) parts.push(`plus delivery ${inr(b.shippingPaise)}`);
  if (b.pickupFeePaise) parts.push(`less pickup charge ${inr(b.pickupFeePaise)}`);
  return { max: b.refundPaise, why: parts.join(", "), pointsBack: b.pointsBack, shipping: b.shippingPaise > 0 };
}

/** Suggest skipping the pickup: missing items, or low-value damaged/expired food we'd only throw away. */
export function suggestNoPickup(reason: string, refundPaise: number) {
  if (reason === "MISSING_ITEM") return true;
  return (reason === "DAMAGED" || reason === "EXPIRED") && refundPaise < NO_PICKUP_BELOW_PAISE;
}

/* ---------------- Numbering ---------------- */

/** RET-10001, RET-10002… Runs inside the caller's transaction so two requests never share a number. */
export async function nextReturnNumber(tx: Tx) {
  const row = await tx.setting.findUnique({ where: { key: "returnSeq" } });
  const n = (row ? Number(row.value) : 10000) + 1;
  await tx.setting.upsert({ where: { key: "returnSeq" }, update: { value: String(n) }, create: { key: "returnSeq", value: String(n) } });
  return `RET-${n}`;
}

/** Same sequence as src/lib/orders/orders.ts nextOrderNumber (kept in step through the shared "orderSeq" setting). */
async function nextOrderNumber(tx: Tx) {
  const row = await tx.setting.findUnique({ where: { key: "orderSeq" } });
  const n = (row ? Number(row.value) : 100000) + 1;
  await tx.setting.upsert({ where: { key: "orderSeq" }, update: { value: String(n) }, create: { key: "orderSeq", value: String(n) } });
  return `NFZ-${n}`;
}

/* ---------------- Creating a request ---------------- */

export type NewReturnInput = {
  type: ReturnType;
  reason: ReturnReason;
  note: string | null;
  resolution: "REFUND_SOURCE" | "REFUND_BANK" | "POINTS" | "REPLACEMENT";
  refundUpi: string | null;
  items: { orderItemId: string; qty: number; exchangeVariantId: string | null }[];
  photos: { fileName: string; mimeType: string; sizeBytes: number }[];
};

export class ReturnError extends Error {}

/** Variants a line may be exchanged for: active, in stock, a different pack, priced from 60% up to the paid unit price. */
export async function exchangeOptions(unitPaise: number, currentVariantId: string, tx: Tx | typeof db = db) {
  const vs = await tx.variant.findMany({
    where: {
      id: { not: currentVariantId },
      isActive: true,
      product: visibleProductWhere(),
      pricePaise: { lte: unitPaise, gte: Math.floor((unitPaise * EXCHANGE_MIN_PRICE_PCT) / 100) },
      batches: { some: { qtyOnHand: { gt: 0 }, expiryDate: { gt: new Date() }, recalledAt: null } },
    },
    include: { product: { select: { name: true, id: true } } },
    orderBy: [{ pricePaise: "desc" }],
    take: 40,
  });
  return vs.map((v) => ({ variantId: v.id, productId: v.product.id, name: `${v.product.name} · ${v.label}`, pricePaise: v.pricePaise }));
}

/**
 * Validates a customer's request against the policy and saves it (with its photos) in one transaction.
 * Throws ReturnError with a message that can be shown to the customer.
 */
export async function createReturnRequest(userId: string, orderNumber: string, input: NewReturnInput) {
  const order = await db.order.findFirst({ where: { number: orderNumber, userId }, include: { items: true } });
  if (!order) throw new ReturnError("Order not found");
  const elig = await returnEligibility(order);
  if (!elig.ok) throw new ReturnError(elig.why ?? "This order can't be returned");
  const { reason, type } = input;
  if (!(RETURN_REASONS as readonly string[]).includes(reason)) throw new ReturnError("Choose a reason");
  if (!typesFor(reason).includes(type)) throw new ReturnError(`For "${RETURN_REASON_LABEL[reason]}" choose ${typesFor(reason).map((t) => RETURN_TYPE_LABEL[t].toLowerCase()).join(" or ")}.`);
  const windowEnd = +elig.deliveredAt! + RETURN_WINDOW_DAYS[reason] * DAY;
  if (Date.now() > windowEnd) throw new ReturnError(`Requests for "${RETURN_REASON_LABEL[reason]}" must be raised within ${RETURN_WINDOW_DAYS[reason] * 24} hours of delivery.`);

  const lines = input.items.filter((l) => l.qty > 0);
  if (lines.length === 0) throw new ReturnError("Choose at least one item and how many");
  if (new Set(lines.map((l) => l.orderItemId)).size !== lines.length) throw new ReturnError("Each item can be listed once");
  for (const l of lines) {
    const item = order.items.find((i) => i.id === l.orderItemId);
    if (!item) throw new ReturnError("One of the items isn't part of this order");
    if (!Number.isInteger(l.qty) || l.qty < 1) throw new ReturnError("Quantities must be whole numbers");
    const left = elig.remaining.get(item.id) ?? 0;
    if (l.qty > left) throw new ReturnError(left === 0 ? `${item.productName} is already part of another request` : `You can return up to ${left} of ${item.productName}`);
    if (type === "EXCHANGE") {
      if (!l.exchangeVariantId) throw new ReturnError(`Choose what you'd like instead of ${item.productName}`);
      const opts = await exchangeOptions(item.unitPaise, item.variantId);
      if (!opts.some((o) => o.variantId === l.exchangeVariantId)) {
        throw new ReturnError(`That pack can't be swapped for ${item.productName}. Pick one at the same price or a little lower that's in stock.`);
      }
    } else {
      l.exchangeVariantId = null;
    }
  }

  const photoNeeded = (PHOTO_REQUIRED as string[]).includes(reason);
  if (photoNeeded && input.photos.length === 0) throw new ReturnError("Please add at least one photo showing the problem (the pack, label or damage).");
  if (input.photos.length > MAX_PHOTOS) throw new ReturnError(`Add up to ${MAX_PHOTOS} photos`);

  let resolution = input.resolution;
  let refundUpi: string | null = null;
  if (type !== "RETURN") resolution = "REPLACEMENT";
  else {
    if (resolution === "REPLACEMENT") throw new ReturnError("Choose how you'd like your refund");
    const cod = order.paymentMethod === "COD";
    if (resolution === "REFUND_SOURCE" && cod) throw new ReturnError("Cash-on-delivery orders are refunded to your UPI id or as Club points");
    if (resolution === "REFUND_BANK") {
      if (!cod) throw new ReturnError("Prepaid orders are refunded to the original payment method");
      refundUpi = (input.refundUpi ?? "").trim();
      if (!UPI_RE.test(refundUpi)) throw new ReturnError("Enter a valid UPI id, like name@okbank");
    }
  }
  // "Whole order" for the shipping refund counts only items coming back for a refund (not replacements).
  const est = refundFor(order, lines, reason, await claimedQty(order.id, db, undefined, "RETURN"));
  const pickupNeeded = !suggestNoPickup(reason, est.refundPaise);

  const created = await db.$transaction(async (tx) => {
    // Re-check open count and quantities inside the transaction (double submits).
    const open = await tx.returnRequest.count({ where: { orderId: order.id, status: { in: OPEN_STATUSES } } });
    if (open >= MAX_OPEN_PER_ORDER) throw new ReturnError(`You already have ${open} requests open on this order.`);
    const fresh = await claimedQty(order.id, tx);
    for (const l of lines) {
      const item = order.items.find((i) => i.id === l.orderItemId)!;
      if (l.qty + (fresh.get(item.id) ?? 0) > item.qty) throw new ReturnError(`${item.productName} is already part of another request`);
    }
    const number = await nextReturnNumber(tx);
    const r = await tx.returnRequest.create({
      data: {
        number,
        orderId: order.id,
        userId,
        type,
        reason,
        note: input.note,
        resolution,
        refundPaise: type === "RETURN" ? est.refundPaise : 0,
        refundUpi,
        pickupNeeded,
        items: { create: lines.map((l) => ({ orderItemId: l.orderItemId, qty: l.qty, exchangeVariantId: l.exchangeVariantId })) },
        photos: { create: input.photos },
      },
    });
    await tx.orderEvent.create({
      data: { orderId: order.id, status: order.status, actor: "customer", note: `${RETURN_TYPE_LABEL[type]} request ${number} raised: ${RETURN_REASON_LABEL[reason]}` },
    });
    return r;
  });
  await notifyReturn({ number: created.number, orderNumber: order.number, phone: order.shipPhone }, "REQUESTED");
  return created;
}

/* ---------------- Customer messages ---------------- */

const RETURN_MESSAGES: Record<string, (r: { number: string; orderNumber: string }, extra?: string) => string> = {
  REQUESTED: (r) => `We've received your request ${r.number} for order ${r.orderNumber}. Our team will review it within 1–2 working days.`,
  APPROVED: (r, x) => `Good news: your request ${r.number} is approved.${x ? ` ${x}` : ""}`,
  REJECTED: (r, x) => `Sorry, we couldn't approve request ${r.number}.${x ? ` Reason: ${x}.` : ""} Reply to this message if you'd like to talk to us.`,
  PICKUP_SCHEDULED: (r, x) => `A courier will pick up the items for ${r.number}${x ? ` (${x})` : ""}. Please keep them packed and ready.`,
  PICKED_UP: (r) => `The items for ${r.number} have been picked up. We'll update you once they reach us.`,
  RECEIVED: (r) => `We've received the items for ${r.number} and are checking them.`,
  // Points and store wallet refunds are instant; only money back to a bank, card or UPI takes days to show.
  REFUNDED: (r, x) => `Your refund for ${r.number} is done${x ? `: ${x}` : ""}.${x && /club points|wallet/i.test(x) ? "" : " Bank refunds can take 5–7 working days to show."}`,
  REPLACED: (r, x) => `Your replacement for ${r.number} is on its way${x ? ` as order ${x}` : ""}. Track it at ${siteUrl()}/track${x ? `?number=${encodeURIComponent(x)}` : ""}`,
  CLOSED: (r, x) => `Request ${r.number} is now closed.${x ? ` ${x}` : ""}`,
  CANCELLED: (r) => `You cancelled request ${r.number}. Nothing more is needed from you.`,
};

/** WhatsApp the customer about a change to their request. Never throws. */
export async function notifyReturn(r: { number: string; orderNumber: string; phone: string }, status: string, extra?: string) {
  const msg = RETURN_MESSAGES[status];
  if (!msg) return;
  try {
    await notify("WHATSAPP", r.phone, `return_${status.toLowerCase()}`, msg(r, extra));
  } catch (e) {
    console.error("return notification failed", e);
  }
}

/* ---------------- Order status sync ---------------- */

/**
 * Keeps the original order's status in step with its returns:
 * any approved, unresolved request → "Return requested"; none left → back to "Delivered"
 * (an order that was fully refunded is moved to "Refunded" by the refund itself).
 * Changes are written directly with an OrderEvent so the customer doesn't get a second "delivered" message.
 */
export async function syncOrderStatus(orderId: string, actor: string, note?: string) {
  const moved = await db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
    if (!order) return null;
    const active = await tx.returnRequest.count({ where: { orderId, status: { in: ACTIVE_STATUSES } } });
    let to: string | null = null;
    if (active > 0 && order.status === "DELIVERED") to = "RETURN_REQUESTED";
    if (active === 0 && order.status === "RETURN_REQUESTED") to = "DELIVERED";
    if (!to || !NEXT_STATUSES[order.status]?.includes(to)) return null;
    // Conditional update: only if nobody changed the status meanwhile.
    const res = await tx.order.updateMany({ where: { id: orderId, status: order.status }, data: { status: to } });
    if (res.count === 1) {
      await tx.orderEvent.create({ data: { orderId, status: to, actor, note: note ?? (to === "DELIVERED" ? "Return finished" : "Return approved") } });
      return { from: order.status };
    }
    return null;
  });
  if (moved) emitOrderEvent("order.status_changed", orderId, { previous_status: moved.from });
}

/* ---------------- Restock ---------------- */

/**
 * Puts returned units back on the shelf in the batches they were sold from (QC passed only).
 * Units from a recalled or expired batch (or one expiring within 30 days) are not restocked;
 * a zero-quantity DAMAGE line records why. Returns a short summary.
 */
export async function restockReturn(tx: Tx, returnId: string, actor: string, restock: boolean) {
  const r = await tx.returnRequest.findUniqueOrThrow({ where: { id: returnId }, include: { items: true, order: { select: { id: true, number: true } } } });
  const soon = new Date(Date.now() + 30 * DAY);
  const done: string[] = [];
  for (const it of r.items) {
    const allocs = await tx.batchAllocation.findMany({ where: { orderItemId: it.orderItemId }, include: { batch: true }, orderBy: { batch: { expiryDate: "desc" } } });
    let left = it.qty;
    for (const a of allocs) {
      if (left === 0) break;
      // Units of this batch already returned from this order (earlier requests).
      const back = await tx.stockMovement.aggregate({ where: { batchId: a.batchId, orderId: r.orderId, reason: "RETURN" }, _sum: { qty: true } });
      const room = Math.max(0, a.qty - (back._sum.qty ?? 0));
      const take = Math.min(left, room);
      if (take === 0) continue;
      left -= take;
      const unusable = a.batch.recalledAt ? "batch recalled" : a.batch.expiryDate <= soon ? "batch expired or expiring within 30 days" : null;
      if (restock && !unusable) {
        await tx.batch.update({ where: { id: a.batchId }, data: { qtyOnHand: { increment: take } } });
        await tx.stockMovement.create({ data: { batchId: a.batchId, qty: take, reason: "RETURN", orderId: r.orderId, actor, note: `Restocked from ${r.number}` } });
        done.push(`${take} back to batch ${a.batch.batchNo}`);
      } else {
        const why = !restock ? "not restocked (failed check or staff choice)" : `not restocked: ${unusable}`;
        await tx.stockMovement.create({ data: { batchId: a.batchId, qty: 0, reason: "DAMAGE", orderId: r.orderId, actor, note: `${take} unit(s) from ${r.number} ${why}` } });
        done.push(`${take} from batch ${a.batch.batchNo} ${why}`);
      }
    }
  }
  return done.join("; ");
}

/* ---------------- Replacement / exchange order ---------------- */

/**
 * Creates the zero-value order that sends the replacement (same item) or exchange (chosen pack).
 * Mirrors createOrder's stock allocation (FEFO) but prices every line at ₹0 and starts it Confirmed + Paid.
 * Throws ReturnError("…out of stock…") if a line can't be filled.
 */
export async function createReplacementOrder(returnId: string, actor: string) {
  const result = await db.$transaction(async (tx) => {
    const r = await tx.returnRequest.findUniqueOrThrow({ where: { id: returnId }, include: { items: true, order: { include: { items: true } } } });
    if (r.replacementOrderId) throw new ReturnError("A replacement order was already created for this request");
    const o = r.order;
    const number = await nextOrderNumber(tx);
    const note = `Replacement for ${r.number}`;
    const created = await tx.order.create({
      data: {
        number,
        userId: o.userId,
        status: "CONFIRMED",
        paymentMethod: "ONLINE",
        paymentStatus: "PAID",
        paymentRef: note,
        shipName: o.shipName,
        shipPhone: o.shipPhone,
        shipLine1: o.shipLine1,
        shipLine2: o.shipLine2,
        shipCity: o.shipCity,
        shipState: o.shipState,
        shipPincode: o.shipPincode,
        gstin: o.gstin,
        subtotalPaise: 0,
        discountPaise: 0,
        shippingPaise: 0,
        codFeePaise: 0,
        totalPaise: 0,
        taxPaise: 0,
        channel: o.channel,
        createdBy: actor,
        notes: note,
        replacesReturnId: r.id,
        events: { create: { status: "CONFIRMED", actor, note: `${note} (order ${o.number})` } },
      },
    });
    for (const it of r.items) {
      const orig = o.items.find((i) => i.id === it.orderItemId);
      if (!orig) continue;
      const variantId = it.exchangeVariantId ?? orig.variantId;
      const v = await tx.variant.findUniqueOrThrow({ where: { id: variantId }, include: { product: true } });
      const line = await tx.orderItem.create({
        data: {
          orderId: created.id,
          variantId,
          productName: v.product.name,
          variantLabel: v.label,
          sku: v.sku,
          hsnCode: v.product.hsnCode,
          gstRatePct: v.product.gstRatePct,
          qty: it.qty,
          unitPaise: 0,
          mrpPaise: v.mrpPaise,
          linePaise: 0,
        },
      });
      try {
        await allocateFefo(tx, line.id, variantId, it.qty, actor);
      } catch (e) {
        if (e instanceof Error && e.message === "OUT_OF_STOCK") throw new ReturnError(`${v.product.name} · ${v.label} is out of stock, so the replacement can't be created yet. Refund instead, or try again after restocking.`);
        throw e;
      }
    }
    // Claim the request in the same transaction so two clicks can't create two orders.
    const claimed = await tx.returnRequest.updateMany({
      where: { id: r.id, replacementOrderId: null },
      data: { replacementOrderId: created.id, status: "REPLACED", resolution: "REPLACEMENT" },
    });
    if (claimed.count !== 1) throw new ReturnError("A replacement order was already created for this request");
    await tx.orderEvent.create({ data: { orderId: o.id, status: o.status, actor, note: `${r.number}: replacement order ${number} created` } });
    return { order: created, request: r };
  });
  emitOrderEvent("order.created", result.order.id);
  return result;
}

/* ---------------- Reports ---------------- */

export async function returnStats(days: number) {
  const since = new Date(Date.now() - days * DAY);
  const [requests, delivered] = await Promise.all([
    db.returnRequest.findMany({
      where: { createdAt: { gte: since } },
      select: { id: true, reason: true, status: true, resolution: true, refundPaise: true, createdAt: true, updatedAt: true, items: { select: { orderItemId: true, qty: true } } },
    }),
    db.order.count({ where: { channel: "RETAIL", events: { some: { status: "DELIVERED", createdAt: { gte: since } } } } }),
  ]);
  const byReason = new Map<string, number>();
  for (const r of requests) byReason.set(r.reason, (byReason.get(r.reason) ?? 0) + 1);
  const itemIds = requests.flatMap((r) => r.items.map((i) => i.orderItemId));
  const orderItems = itemIds.length ? await db.orderItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, productName: true } }) : [];
  const nameOf = new Map(orderItems.map((i) => [i.id, i.productName]));
  const byProduct = new Map<string, number>();
  for (const r of requests) for (const i of r.items) {
    const n = nameOf.get(i.orderItemId) ?? "Unknown";
    byProduct.set(n, (byProduct.get(n) ?? 0) + i.qty);
  }
  // Resolution time: from request to its final state (last update of a finished request).
  const finished = requests.filter((r) => ["REFUNDED", "REPLACED", "CLOSED", "REJECTED"].includes(r.status));
  const avgDays = finished.length ? finished.reduce((s, r) => s + (+r.updatedAt - +r.createdAt), 0) / finished.length / DAY : null;
  const paid = requests.filter((r) => r.status !== "REQUESTED" && ["REFUNDED", "CLOSED", "REPLACED"].includes(r.status));
  const refundMoney = paid.filter((r) => r.resolution === "REFUND_SOURCE" || r.resolution === "REFUND_BANK" || r.resolution === "WALLET").reduce((s, r) => s + r.refundPaise, 0);
  const refundPoints = paid.filter((r) => r.resolution === "POINTS").reduce((s, r) => s + pointsFor(r.refundPaise), 0);
  return {
    days,
    requests: requests.length,
    delivered,
    rate: delivered ? requests.length / delivered : null,
    byReason: [...byReason.entries()].sort((a, b) => b[1] - a[1]),
    topProducts: [...byProduct.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
    avgResolutionDays: avgDays,
    refundMoneyPaise: refundMoney,
    refundPoints,
  };
}
