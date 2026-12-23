import { nextInSequence } from "@/lib/core/sequence";
import { emitOrderEvent } from "@/lib/messaging/webhooks";
import { autopayLive, paymentToken } from "@/lib/payments/razorpayRecurring";
import { sendPurchaseToMeta } from "@/lib/marketing/metaCapi";
import type { Order, Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { notify, notifyOrderStatus } from "@/lib/messaging/notify";
import { loyaltyOnStatus, pointsBalance } from "@/lib/marketing/loyalty";
import type { Quote } from "@/lib/catalog/pricing";
import { parseOffersApplied } from "@/lib/marketing/offers";
import { debitWallet, lockUser, reverseWalletSpend } from "@/lib/payments/wallet";
import { bookSlotTx } from "@/lib/shipping/localBooking";
import { slotLabel } from "@/lib/shipping/localSlots";
import { applyOrderRules } from "@/lib/orders/orderTags";
import { UNPAID_HOLD_MINUTES, notifyPaymentLapsed } from "@/lib/payments/paymentRecovery";
import { recordAffiliateSale } from "@/lib/marketing/affiliates";
import { pickingOrder } from "@/lib/inventory/warehouseRules";
import { warehouseRankFor } from "@/lib/inventory/warehouses";
import { usePackagingForOrder } from "@/lib/orders/packaging";
import { sendNewOrderAlert } from "@/lib/orders/orderAlerts";
import { getSettings } from "@/lib/core/settings";
import { creditPosition, orderBalance } from "@/lib/b2b/b2b";
import { preferFullShelfLife, shortDatedBatches, shortShelfLifeMessage, type ShortBatch } from "@/lib/catalog/shelfLifeRules";

type Tx = Prisma.TransactionClient;


/** Batches packed for an order with less than the store's minimum shelf life left, or null when none (or no minimum). */
export async function shortDatedForOrder(tx: Tx | typeof db, orderId: string): Promise<{ minDays: number; batches: ShortBatch[] } | null> {
  const minDays = (await getSettings(tx)).minShelfLifeDays;
  if (!(minDays > 0)) return null;
  const allocs = await tx.batchAllocation.findMany({ where: { orderItem: { orderId } }, select: { batch: { select: { batchNo: true, expiryDate: true } }, orderItem: { select: { sku: true } } } });
  const batches = shortDatedBatches(allocs.map((a) => ({ batchNo: a.batch.batchNo, expiryDate: a.batch.expiryDate, sku: a.orderItem.sku })), new Date(), minDays);
  return batches.length ? { minDays, batches } : null;
}

export const ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING_PAYMENT: "Awaiting payment",
  COD_CONFIRM: "Awaiting COD confirmation",
  CONFIRMED: "Confirmed",
  PACKED: "Packed",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  RTO: "Returned to origin",
  RETURN_REQUESTED: "Return requested",
  REFUNDED: "Refunded",
};

/** Allowed status moves. Anything else is rejected. */
export const NEXT_STATUSES: Record<string, string[]> = {
  PENDING_PAYMENT: ["CONFIRMED", "CANCELLED"],
  COD_CONFIRM: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PACKED", "CANCELLED"],
  PACKED: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED", "RTO"],
  DELIVERED: ["RETURN_REQUESTED"],
  RETURN_REQUESTED: ["REFUNDED", "DELIVERED"],
  RTO: ["REFUNDED", "CANCELLED"],
  // A cancelled order that was already paid moves to REFUNDED once the money is returned.
  CANCELLED: ["REFUNDED"],
  REFUNDED: [],
};

/** Thrown when a status move is refused by changeOrderStatus's onlyFrom guard. */
export class StatusMoveError extends Error {}

/** Statuses where reserved stock goes back on the shelf. */
const RELEASES_STOCK = new Set(["CANCELLED"]);

export async function nextOrderNumber(tx: Tx) {
  return `NFZ-${await nextInSequence(tx, "orderSeq", 100000)}`;
}

/**
 * Reserve stock from the batches that expire first (FEFO). Throws if not enough stock.
 * Expired and recalled batches are never picked. Each batch taken is written to the stock ledger.
 * Warehouses: batches in the warehouses serving the delivery state go first (see warehouseRank);
 * pass `rank` to reuse one ranking for every line of an order, otherwise it is worked out from the order.
 */
export async function allocateFefo(tx: Tx, orderItemId: string, variantId: string, qty: number, actor = "system", rank?: Map<string, number>) {
  const item = await tx.orderItem.findUnique({ where: { id: orderItemId }, select: { orderId: true, order: { select: { shipState: true } } } });
  const order = rank ?? (await warehouseRankFor(tx, item?.order.shipState));
  const now = new Date();
  // Batches with enough shelf life left (Settings → minimum shelf life at dispatch) go first; short-dated ones are
  // only used when nothing else is left, and then the order can't ship until they are swapped.
  const batches = preferFullShelfLife(
    pickingOrder(
      await tx.batch.findMany({
        where: { variantId, qtyOnHand: { gt: 0 }, expiryDate: { gt: now }, recalledAt: null },
        orderBy: { expiryDate: "asc" },
      }),
      order,
    ),
    now,
    (await getSettings(tx)).minShelfLifeDays,
  );
  let need = qty;
  for (const b of batches) {
    if (need === 0) break;
    const take = Math.min(need, b.qtyOnHand);
    // Conditional decrement guards against two orders taking the same units.
    const res = await tx.batch.updateMany({ where: { id: b.id, qtyOnHand: { gte: take }, recalledAt: null }, data: { qtyOnHand: { decrement: take } } });
    if (res.count !== 1) continue;
    await tx.batchAllocation.create({ data: { orderItemId, batchId: b.id, qty: take } });
    await tx.stockMovement.create({ data: { batchId: b.id, qty: -take, reason: "SALE", orderId: item?.orderId ?? null, actor } });
    need -= take;
  }
  if (need > 0) throw new Error("OUT_OF_STOCK");
}

export type ShipTo = {
  name: string; phone: string; line1: string; line2?: string | null; city: string; state: string; pincode: string; gstin?: string | null;
};

/** WALLET: paid in full from the customer's store wallet at checkout (prepaid, confirmed at once). */
export type PaymentMethod = "ONLINE" | "COD" | "CREDIT" | "BANK_TRANSFER" | "WALLET" | "ADVANCE";

export type B2BOrderOptions = {
  businessId: string;
  poNumber?: string | null;
  creditDays?: number;
  needsEwayBill?: boolean;
  quoteId?: string | null;
  /** Part-advance orders (paymentMethod ADVANCE): the advance to receive before confirming. */
  advancePaise?: number;
};

const INITIAL: Record<PaymentMethod, { status: string; paymentStatus: string }> = {
  ONLINE: { status: "PENDING_PAYMENT", paymentStatus: "PENDING" },
  BANK_TRANSFER: { status: "PENDING_PAYMENT", paymentStatus: "PENDING" },
  COD: { status: "COD_CONFIRM", paymentStatus: "COD_DUE" },
  CREDIT: { status: "CONFIRMED", paymentStatus: "CREDIT_DUE" },
  WALLET: { status: "CONFIRMED", paymentStatus: "PAID" },
  ADVANCE: { status: "PENDING_PAYMENT", paymentStatus: "ADVANCE_DUE" },
};

export async function createOrder(
  userId: string,
  quote: Quote,
  ship: ShipTo,
  paymentMethod: PaymentMethod,
  b2b?: B2BOrderOptions,
  // silent: skip the "order placed" message, e.g. a staff-entered order that is confirmed straight away.
  extra: {
    subscriptionId?: string; actor?: string; note?: string; silent?: boolean;
    /** Partial COD: advance to pay online first. The order waits in PENDING_PAYMENT / ADVANCE_DUE. */
    codAdvancePaise?: number;
    /** COD risk check result, stored on the order. */
    risk?: { score: number; flags: string[] };
    /** Gift order: message card and sender name (plain text). The wrap fee comes from the quote. */
    gift?: { message?: string | null; from?: string | null };
    /**
     * Store wallet money paid towards this order (from quote.wallet.usedPaise). Debited inside the
     * order transaction and recorded as amountPaidPaise, so the gateway charge, the courier's COD
     * amount and the packing slip all work on what is left to pay.
     */
    walletPaise?: number;
    /** Campaign attribution (src/lib/marketing/utmCookie.ts). Only for orders the customer placed themselves. */
    utm?: { utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; landingRef: string | null; hasGclid: boolean; hasFbclid: boolean; adMatch?: string | null };
    /**
     * Local delivery by our own riders: the slot the customer picked (IST date + DeliverySlot id).
     * Re-checked (exists, open, before cut-off, not full) inside the order transaction; throws a
     * SlotError (message "SLOT_<problem>") if it can't be booked. The quote must be priced with
     * localDelivery: true. Retail website orders only.
     */
    local?: { date: string; slotId: string };
    /** Express delivery was chosen and priced into quote.shippingPaise (quote.express). */
    express?: boolean;
  } = {},
) {
  const partialCod = paymentMethod === "COD" && (extra.codAdvancePaise ?? 0) > 0;
  const walletPaise = Math.max(0, Math.floor(extra.walletPaise ?? 0));
  if (walletPaise > quote.totalPaise) throw new Error("Wallet amount is more than the order total");
  if (paymentMethod === "WALLET" && walletPaise !== quote.totalPaise) throw new Error("WALLET_INSUFFICIENT");
  if (walletPaise > 0 && b2b) throw new Error("The store wallet can't be used on business orders");
  // Build-your-own boxes: complete boxes are stored like offers (type "BOX") so the per-line split
  // reaches invoices, credit notes and GST reports; their packs carry bundleId + bundleKey.
  const boxes = (quote.boxes ?? []).filter((b) => b.complete);
  const completeKeys = new Set(boxes.map((b) => b.bundleKey));
  const boxApplied = boxes.filter((b) => b.discountPaise > 0).map((b) => ({
    id: b.bundleId, name: b.name, label: b.name, type: "BOX", discountPaise: b.discountPaise, lines: b.lines, bundleKey: b.bundleKey,
  }));
  const applied = [...(quote.offersApplied ?? []), ...boxApplied];
  if (extra.local && (b2b || extra.subscriptionId)) throw new Error("Local delivery is for retail orders only");
  if (extra.local && !quote.localDelivery) throw new Error("The quote was not priced for local delivery");
  // Any order (retail or business) over the e-way bill limit (Settings, default ₹50,000) needs one before shipping.
  const ewayAbovePaise = (await getSettings()).ewayBillAbovePaise;
  const needsEwayBill = !!b2b?.needsEwayBill || quote.totalPaise > ewayAbovePaise;
  const order = await db.$transaction(async (tx) => {
    // Credit orders: lock the business row and re-check the credit left inside this transaction,
    // so several orders sent at the same moment can't spend past the limit (throws CREDIT_CHANGED).
    // Part-advance orders too: their balance (total − advance) becomes a credit invoice once confirmed.
    if (b2b && (paymentMethod === "CREDIT" || paymentMethod === "ADVANCE")) {
      const biz = await tx.businessAccount.update({ where: { id: b2b.businessId }, data: { creditLimitPaise: { increment: 0 } }, select: { id: true, creditLimitPaise: true } });
      const pos = await creditPosition(biz, tx);
      const onTerms = paymentMethod === "CREDIT" ? quote.totalPaise : quote.totalPaise - (b2b.advancePaise ?? 0);
      if (pos.overduePaise > 0 || onTerms > pos.availablePaise) throw new Error("CREDIT_CHANGED");
    }
    // Slot first: it locks the slot row, so the capacity check holds until this order is saved.
    const slot = extra.local ? await bookSlotTx(tx, extra.local) : null;
    const number = await nextOrderNumber(tx);
    const { status, paymentStatus } = partialCod ? { status: "PENDING_PAYMENT", paymentStatus: "ADVANCE_DUE" } : INITIAL[paymentMethod];
    const dueDate = paymentMethod === "CREDIT" && b2b?.creditDays ? new Date(Date.now() + b2b.creditDays * 86400000) : null;
    const created = await tx.order.create({
      data: {
        number,
        userId,
        status,
        paymentMethod,
        paymentStatus,
        shipName: ship.name,
        shipPhone: ship.phone,
        shipLine1: ship.line1,
        shipLine2: ship.line2 || null,
        shipCity: ship.city,
        shipState: ship.state,
        shipPincode: ship.pincode,
        gstin: ship.gstin || null,
        subtotalPaise: quote.subtotalPaise,
        discountPaise: quote.discountPaise,
        shippingPaise: quote.shippingPaise,
        codFeePaise: quote.codFeePaise,
        totalPaise: quote.totalPaise,
        taxPaise: quote.taxPaise,
        couponCode: quote.coupon?.code ?? quote.referral?.code ?? null,
        referrerId: quote.referral?.referrerId ?? null,
        pointsRedeemed: quote.points.redeemed,
        pointsValuePaise: quote.points.valuePaise,
        subscriptionId: extra.subscriptionId ?? null,
        channel: b2b ? "B2B" : "RETAIL",
        businessId: b2b?.businessId ?? null,
        poNumber: b2b?.poNumber || null,
        dueDate,
        needsEwayBill,
        quoteId: b2b?.quoteId ?? null,
        advancePaise: paymentMethod === "ADVANCE" ? Math.max(0, b2b?.advancePaise ?? 0) : 0,
        codAdvancePaise: partialCod ? extra.codAdvancePaise! : 0,
        walletPaise,
        amountPaidPaise: walletPaise,
        ...(paymentMethod === "WALLET" ? { paymentRef: "WALLET" } : {}),
        giftWrap: !!quote.giftWrap,
        giftWrapPaise: quote.giftWrapPaise ?? 0,
        giftMessage: extra.gift?.message || null,
        giftFrom: extra.gift?.from || null,
        offerDiscountPaise: (quote.offerDiscountPaise ?? 0) + (quote.boxDiscountPaise ?? 0),
        offersApplied: applied.length ? JSON.stringify(applied) : null,
        ...(extra.utm ?? {}),
        ...(slot ? { deliveryMode: "LOCAL", ...slot } : {}),
        ...(extra.express && quote.express && !slot ? { express: true } : {}),
        ...(extra.risk ? { riskScore: extra.risk.score, riskFlags: extra.risk.flags.join(",") || null } : {}),
        events: {
          create: {
            status,
            actor: extra.actor ?? "customer",
            note: (extra.note ?? (b2b ? `Bulk order placed${b2b.poNumber ? ` · PO ${b2b.poNumber}` : ""}` : partialCod ? `Order placed · COD with ₹${(extra.codAdvancePaise! / 100).toFixed(2)} advance due online` : "Order placed"))
              + (paymentMethod === "WALLET" ? " · paid in full from the store wallet" : walletPaise > 0 ? ` · ₹${(walletPaise / 100).toFixed(2)} paid from the store wallet` : "")
              + (slot ? ` · local delivery ${slotLabel(slot.slotDate, slot.slotStartMin, slot.slotEndMin)}` : "")
              + (extra.express && quote.express && !slot ? " · express delivery" : ""),
          },
        },
      },
    });
    const rank = await warehouseRankFor(tx, ship.state);
    for (const l of quote.lines) {
      const item = await tx.orderItem.create({
        data: {
          orderId: created.id,
          variantId: l.variantId,
          productName: l.productName,
          variantLabel: l.variantLabel,
          sku: l.sku,
          hsnCode: l.hsnCode,
          gstRatePct: l.gstRatePct,
          qty: l.qty,
          unitPaise: l.unitPaise,
          mrpPaise: l.mrpPaise,
          linePaise: l.linePaise,
          bundleKey: l.bundleKey ?? null,
          bundleId: l.bundleKey && completeKeys.has(l.bundleKey) ? l.bundleId ?? null : null,
        },
      });
      await allocateFefo(tx, item.id, l.variantId, l.qty, "system", rank);
    }
    // Free gifts from offers: ₹0 lines, picked and stock-allocated like any other item.
    for (const g of quote.freeGifts ?? []) {
      const item = await tx.orderItem.create({
        data: {
          orderId: created.id, variantId: g.variantId, productName: g.productName, variantLabel: g.variantLabel, sku: g.sku, hsnCode: g.hsnCode,
          gstRatePct: g.gstRatePct, qty: g.qty, unitPaise: 0, mrpPaise: g.mrpPaise, linePaise: 0, isFreeGift: true,
        },
      });
      await allocateFefo(tx, item.id, g.variantId, g.qty, "system", rank);
    }
    // Count each offer's use; a limit reached since the cart was priced stops the order.
    for (const o of quote.offersApplied ?? []) {
      const res = await tx.offer.updateMany({
        where: { id: o.id, isActive: true, OR: [{ usageLimit: null }, { usageLimit: { gt: tx.offer.fields.usedCount } }] },
        data: { usedCount: { increment: 1 } },
      });
      if (res.count !== 1) throw new Error("OFFER_CHANGED");
      // Units cap (clearance): take the units only if they are still left, so two checkouts can't oversell it.
      if (o.units) {
        const u = await tx.offer.updateMany({
          where: { id: o.id, OR: [{ maxUnits: null }, { maxUnits: { gte: o.units } }] },
          data: { unitsUsed: { increment: o.units } },
        });
        const after = u.count === 1 ? await tx.offer.findUnique({ where: { id: o.id }, select: { maxUnits: true, unitsUsed: true } }) : null;
        if (!after || (after.maxUnits != null && after.unitsUsed > after.maxUnits)) throw new Error("OFFER_CHANGED");
      }
    }
    // Coupon: counted only if it is still on, in date and under its limit (two checkouts at once can't pass the limit).
    if (quote.coupon) {
      const now = new Date();
      const res = await tx.coupon.updateMany({
        where: {
          code: quote.coupon.code, isActive: true,
          AND: [
            { OR: [{ usageLimit: null }, { usageLimit: { gt: tx.coupon.fields.usedCount } }] },
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
          ],
        },
        data: { usedCount: { increment: 1 } },
      });
      if (res.count !== 1) throw new Error("COUPON_CHANGED");
    }
    if (quote.points.redeemed > 0) {
      await lockUser(tx, userId);
      if ((await pointsBalance(userId, tx)) < quote.points.redeemed) throw new Error("POINTS_CHANGED");
      await tx.loyaltyEntry.create({ data: { userId, points: -quote.points.redeemed, type: "REDEEM", orderId: created.id, note: `Used on order ${number}` } });
    }
    // Wallet money: checked and taken in this same transaction (throws WALLET_INSUFFICIENT if the balance changed).
    if (walletPaise > 0) await debitWallet(tx, userId, walletPaise, "SPEND", { orderId: created.id, note: `Used on order ${number}` });
    return created;
  });
  // Automatic tags, VIP priority and the duplicate check (src/lib/orders/orderTags.ts). Never throws.
  await applyOrderRules(order.id);
  // Influencer / affiliate commission when the order used a partner's code (src/lib/marketing/affiliates.ts). Never throws.
  if (order.couponCode) await recordAffiliateSale(order.id);
  if (!extra.silent) await notifyOrderStatus(order, order.status);
  // Staff new-order alert (src/lib/orders/orderAlerts.ts) when nothing is left to pay online first; online orders
  // are alerted when the payment arrives (changeOrderStatus below). Not for orders staff entered themselves.
  if (order.status !== "PENDING_PAYMENT" && (!extra.actor || extra.actor === "subscription")) void sendNewOrderAlert(order.id);
  // Developer webhooks (src/lib/messaging/webhooks.ts): sent after this returns; never throws.
  emitOrderEvent("order.created", order.id);
  return order;
}

async function releaseStock(tx: Tx, orderId: string, actor = "system") {
  const allocs = await tx.batchAllocation.findMany({ where: { orderItem: { orderId } }, include: { batch: { select: { recalledAt: true } } } });
  for (const a of allocs) {
    await tx.stockMovement.create({ data: { batchId: a.batchId, qty: a.qty, reason: "RELEASE", orderId, actor } });
    if (a.batch.recalledAt) {
      // Units from a recalled batch go straight to quarantine, never back on sale.
      await tx.stockMovement.create({ data: { batchId: a.batchId, qty: -a.qty, reason: "RECALL", orderId, actor, note: "Returned from cancelled order to quarantine" } });
    } else {
      await tx.batch.update({ where: { id: a.batchId }, data: { qtyOnHand: { increment: a.qty } } });
    }
  }
  await tx.batchAllocation.deleteMany({ where: { orderItem: { orderId } } });
}

export async function changeOrderStatus(
  orderId: string,
  to: string,
  actor: string,
  extra: {
    note?: string; courier?: string; awb?: string; paymentStatus?: string; paymentRef?: string;
    /**
     * Narrower than NEXT_STATUSES: the move is only allowed from these statuses, checked inside the
     * transaction (customer self-service uses it so a PACKED order can't be cancelled by the customer).
     */
    onlyFrom?: string[];
    /** Cancellation details stored on the order (to = CANCELLED only). */
    cancel?: { by: "CUSTOMER" | "STAFF" | "SYSTEM"; reason?: string | null; note?: string | null; refundTo?: "WALLET" | "ORIGINAL" | null };
    /** Don't send the usual status message (the caller sends its own). */
    silent?: boolean;
  } = {},
) {
  let from = "";
  const updated = await db.$transaction(async (tx) => {
    // Lock the order row first (a no-op write), then read it: on Postgres two status changes at the same
    // moment (courier update + staff click) would otherwise both read the old status and both apply,
    // e.g. releasing stock or paying points twice. The second one now waits and sees the new status.
    await tx.order.update({ where: { id: orderId }, data: { amountPaidPaise: { increment: 0 } }, select: { id: true } });
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    from = order.status;
    if (!NEXT_STATUSES[order.status]?.includes(to)) throw new Error(`Cannot move order from ${order.status} to ${to}`);
    if (extra.onlyFrom && !extra.onlyFrom.includes(order.status)) throw new StatusMoveError(`Cannot move order from ${order.status} to ${to}`);
    if (order.status === "CANCELLED" && to === "REFUNDED" && order.paymentStatus !== "REFUND_PENDING") {
      throw new Error("This order has no payment to refund");
    }
    // RTO refunded straight away (without the CANCELLED step) must also put the stock back.
    if (RELEASES_STOCK.has(to) || (to === "REFUNDED" && order.status === "RTO")) {
      await releaseStock(tx, orderId);
      // updateMany: a referral code is stored in couponCode too but has no Coupon row (and a coupon may
      // have been deleted since); update would throw and roll back the whole cancel.
      if (order.couponCode) await tx.coupon.updateMany({ where: { code: order.couponCode, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
      for (const o of parseOffersApplied(order.offersApplied)) {
        await tx.offer.updateMany({ where: { id: o.id, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
        // Clearance units go back too (never below 0).
        if (o.units) await tx.offer.updateMany({ where: { id: o.id, unitsUsed: { gte: o.units } }, data: { unitsUsed: { decrement: o.units } } });
      }
    }
    let paymentStatus = extra.paymentStatus;
    // Partial COD: an unpaid advance just lapses; a paid advance is owed back when the order is cancelled
    // before shipping. After a return to origin (RTO) the advance is kept by default to cover the shipping.
    if (!paymentStatus && to === "CANCELLED" && order.paymentMethod === "COD" && order.codAdvancePaid && order.status !== "RTO") paymentStatus = "REFUND_PENDING";
    if (!paymentStatus && to === "CANCELLED" && order.paymentStatus === "ADVANCE_DUE") paymentStatus = "FAILED";
    // Staff confirming a partial-COD order by hand waive the advance: the full amount is collected on delivery.
    if (!paymentStatus && to === "CONFIRMED" && order.paymentStatus === "ADVANCE_DUE") paymentStatus = "COD_DUE";
    if (!paymentStatus && to === "DELIVERED" && order.paymentMethod === "COD") paymentStatus = "PAID";
    if (!paymentStatus && to === "REFUNDED") paymentStatus = "REFUNDED";
    if (!paymentStatus && to === "CANCELLED" && order.paymentStatus === "PENDING") paymentStatus = "FAILED";
    if (!paymentStatus && to === "CANCELLED" && order.paymentStatus === "PAID") paymentStatus = "REFUND_PENDING";
    if (!paymentStatus && to === "CANCELLED" && ["COD_DUE", "CREDIT_DUE"].includes(order.paymentStatus)) paymentStatus = "NOT_DUE";
    if (!paymentStatus && to === "CANCELLED" && order.paymentStatus === "PART_PAID") paymentStatus = "REFUND_PENDING";
    // Store wallet: an order cancelled before anything else was paid gets its wallet money back at once
    // (SPEND_REVERSAL; never twice). If money was also received (paid online, advance paid, fully
    // wallet-paid) the order goes to REFUND_PENDING and the refund is handled by staff as usual.
    let walletBack = 0;
    if (to === "CANCELLED" && order.walletPaise > 0 && paymentStatus && ["FAILED", "NOT_DUE"].includes(paymentStatus)) {
      walletBack = await reverseWalletSpend(tx, order.userId, order.id, `Returned from cancelled order ${order.number}`);
    }
    if (to === "SHIPPED" && order.needsEwayBill && !order.ewayBillNo) {
      throw new Error("Enter the e-way bill number before shipping (order value is above the e-way bill limit)");
    }
    if (to === "PACKED" || to === "SHIPPED") {
      // Never pack or ship units from an expired or recalled batch, whatever the minimum shelf life setting.
      const bad = await tx.batchAllocation.findMany({
        where: { orderItem: { orderId }, batch: { OR: [{ recalledAt: { not: null } }, { expiryDate: { lt: new Date() } }] } },
        select: { batch: { select: { batchNo: true, recalledAt: true } } },
      });
      if (bad.length) {
        const list = [...new Set(bad.map((b) => `${b.batch.batchNo} (${b.batch.recalledAt ? "recalled" : "expired"})`))].join(", ");
        throw new Error(`Order ${order.number} has units from batch ${list}. Swap them for good stock (Inventory → batches) before packing or shipping.`);
      }
    }
    if (to === "SHIPPED") {
      const short = await shortDatedForOrder(tx, orderId);
      if (short) throw new Error(shortShelfLifeMessage(order.number, short.batches, short.minDays));
    }
    // Packaging material (Admin → Packaging) comes off stock once, when the order is packed.
    const packaging = to === "PACKED" ? await usePackagingForOrder(tx, orderId, actor) : null;
    return tx.order.update({
      where: { id: orderId },
      data: {
        status: to,
        ...(paymentStatus ? { paymentStatus } : {}),
        ...(walletBack > 0 ? { amountPaidPaise: Math.max(0, order.amountPaidPaise - walletBack) } : {}),
        ...(extra.paymentRef ? { paymentRef: extra.paymentRef } : {}),
        ...(extra.courier ? { courier: extra.courier } : {}),
        ...(extra.awb ? { awb: extra.awb } : {}),
        // Delivery date for every way an order becomes DELIVERED (staff by hand, courier scan, rider).
        // Courier sync and local delivery then overwrite it with the exact scan / handover time.
        // Affiliate commission, review and reorder follow-ups and courier stats all read it.
        ...(to === "DELIVERED" && !order.deliveredAt ? { deliveredAt: new Date() } : {}),
        ...(to === "CANCELLED" && extra.cancel
          ? {
              cancelledBy: extra.cancel.by,
              cancelReason: extra.cancel.reason ?? null,
              cancelNote: extra.cancel.note?.trim().slice(0, 300) || null,
              // A refund choice only means something when money is owed back.
              cancelRefundTo: paymentStatus === "REFUND_PENDING" ? extra.cancel.refundTo ?? null : null,
            }
          : {}),
        events: { create: { status: to, actor, note: [extra.note, packaging && `Packaging used: ${packaging}`].filter(Boolean).join(" · ") || null } },
      },
    });
  });
  if (!extra.silent) await notifyOrderStatus(updated, to);
  await loyaltyOnStatus(updated, to);
  // Online payment (or partial-COD advance) received: the order is now really placed, so alert staff.
  if (from === "PENDING_PAYMENT" && to === "CONFIRMED" && actor === "system") void sendNewOrderAlert(updated.id);
  emitOrderEvent("order.status_changed", updated.id, { previous_status: from });
  return updated;
}

/**
 * A payment that arrived after the order was cancelled or had expired (an old checkout tab): the money is owed
 * back. Marks the order for refund (Orders → refund) and alerts staff, instead of silently keeping it. Covers
 * full online payments and partial-COD advances. False when it doesn't apply or another payment got there first.
 */
async function owePaymentBack(order: Order, paymentRef: string): Promise<boolean> {
  const advance = order.paymentMethod === "COD" && order.codAdvancePaise > 0;
  if (!advance && order.paymentMethod !== "ONLINE") return false;
  const done = await db.$transaction(async (tx) => {
    // Wallet money used on the order already went back when it was cancelled, so only the online part is still owed.
    const back = advance ? null : await tx.walletEntry.aggregate({ where: { orderId: order.id, type: "SPEND_REVERSAL", amountPaise: { gt: 0 } }, _sum: { amountPaise: true } });
    const r = await tx.order.updateMany({
      where: advance
        ? { id: order.id, status: "CANCELLED", codAdvancePaid: false, paymentStatus: { in: ["FAILED", "ADVANCE_DUE", "NOT_DUE"] } }
        : { id: order.id, status: "CANCELLED", paymentStatus: { in: ["FAILED", "PENDING"] } },
      data: advance
        ? { paymentStatus: "REFUND_PENDING", codAdvancePaid: true, codAdvanceRef: paymentRef, amountPaidPaise: { increment: order.codAdvancePaise } }
        : { paymentStatus: "REFUND_PENDING", paymentRef, refundedPaise: { increment: back?._sum.amountPaise ?? 0 } },
    });
    if (r.count !== 1) return false;
    await tx.orderEvent.create({ data: { orderId: order.id, status: "CANCELLED", actor: "system", note: `${advance ? "Advance payment" : "Payment"} ${paymentRef} arrived after the order was cancelled: refund it` } });
    return true;
  });
  if (done) void sendNewOrderAlert(order.id);
  return done;
}

/**
 * Money arrived that the order wasn't waiting for: paid twice (two tabs, two gateways), or paid after staff had
 * already confirmed it by hand. Written to the order history once per payment, and emailed to the sales team.
 */
async function noteUnexpectedPayment(order: Order, paymentRef: string) {
  if (await db.orderEvent.findFirst({ where: { orderId: order.id, note: { contains: paymentRef } }, select: { id: true } })) return;
  const note = `Extra payment ${paymentRef} received, but this order wasn't waiting for one. Check it in the payment gateway's dashboard and refund it there if it isn't owed`;
  await db.orderEvent.create({ data: { orderId: order.id, status: order.status, actor: "system", note } });
  await notify("EMAIL", "sales-team", "payment_unexpected", `Order ${order.number}: ${note}.`).catch((e) => console.error("unexpected payment alert failed", e));
}

/** Called when the payment gateway confirms payment. Safe to call more than once. */
export async function markPaid(orderId: string, paymentRef: string): Promise<Order | null> {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) return order;
  const known = order.paymentRef === paymentRef || order.codAdvanceRef === paymentRef;
  if (known && order.status !== "PENDING_PAYMENT") return order; // this payment is already on the order
  if (order.status === "CANCELLED" && (await owePaymentBack(order, paymentRef))) return db.order.findUnique({ where: { id: orderId } });
  if (order.status !== "PENDING_PAYMENT" || order.paymentStatus === "PAID") {
    if (!known) await noteUnexpectedPayment(order, paymentRef);
    return db.order.findUnique({ where: { id: orderId } });
  }
  if (order.paymentMethod === "COD" && order.paymentStatus === "ADVANCE_DUE") return markAdvancePaid(order.id, paymentRef);
  let confirmed;
  try {
    confirmed = await changeOrderStatus(orderId, "CONFIRMED", "system", { paymentStatus: "PAID", paymentRef, note: "Payment received", onlyFrom: ["PENDING_PAYMENT"] });
  } catch (e) {
    // The gateway webhook and the browser's verify call can arrive together: the second one finds it already done.
    // It can also have expired in between: look again, so the payment is marked for refund (never PENDING_PAYMENT now).
    if (e instanceof StatusMoveError || (e instanceof Error && e.message.startsWith("Cannot move order"))) return markPaid(orderId, paymentRef);
    throw e;
  }
  // Server-side Purchase for Meta ads (only with the customer's analytics consent; never throws).
  await sendPurchaseToMeta(orderId);
  if (order.subscriptionId) {
    // With UPI AutoPay live, the first box's payment carries the mandate token; keep it for renewals.
    // No token (paid another way, e.g. a card): renewals go by pay link.
    let ref: string | null = paymentRef;
    if (autopayLive() && !paymentRef.startsWith("test_")) {
      const sub = await db.subscription.findUnique({ where: { id: order.subscriptionId }, select: { mandateStatus: true } });
      if (sub && sub.mandateStatus !== "ACTIVE") ref = await paymentToken(paymentRef).catch(() => null);
    }
    if (ref) {
      await db.subscription.updateMany({
        // Never revive a subscription the customer cancelled (or paused) meanwhile.
        where: { id: order.subscriptionId, mandateStatus: { in: ["PENDING", "FAILED"] }, payMode: "AUTOPAY", status: { in: ["ACTIVE", "PAYMENT_ISSUE"] } },
        data: { mandateStatus: "ACTIVE", mandateRef: ref, status: "ACTIVE" },
      });
    }
  }
  return confirmed;
}

/**
 * Partial COD: the advance was paid. Records it (the balance stays COD_DUE for the courier to
 * collect) and confirms the order straight away: the advance shows the customer means it, so no
 * WhatsApp "reply YES" step. Safe to call more than once.
 */
async function markAdvancePaid(orderId: string, paymentRef: string) {
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  // Guarded update: only the first confirmation of this advance wins.
  const claimed = await db.order.updateMany({
    where: { id: orderId, status: "PENDING_PAYMENT", paymentStatus: "ADVANCE_DUE", codAdvancePaid: false },
    // amountPaidPaise already holds any store wallet money used; the advance is added to it.
    data: { codAdvancePaid: true, codAdvanceRef: paymentRef, amountPaidPaise: { increment: order.codAdvancePaise } },
  });
  if (claimed.count !== 1) {
    // Someone else moved the order first: the same payment confirmed twice, or the order expired in between.
    const now = await db.order.findUnique({ where: { id: orderId } });
    return now && now.status !== "PENDING_PAYMENT" && now.codAdvanceRef !== paymentRef ? markPaid(orderId, paymentRef) : now;
  }
  const balance = Math.max(0, order.totalPaise - order.amountPaidPaise - order.codAdvancePaise);
  return changeOrderStatus(orderId, "CONFIRMED", "system", {
    paymentStatus: "COD_DUE",
    note: `Advance ₹${(order.codAdvancePaise / 100).toFixed(2)} received (${paymentRef}) · ₹${(balance / 100).toFixed(2)} to collect on delivery`,
  });
}

/** Cancel online orders (and partial-COD orders whose advance is unpaid) left unpaid for UNPAID_HOLD_MINUTES (30) so their stock goes back on sale. */
export async function expireStaleOrders() {
  const stale = await db.order.findMany({
    // Bank-transfer orders wait for the money to arrive, so they don't expire here.
    // Subscription renewals sent as a payment link get 48 hours.
    where: {
      status: "PENDING_PAYMENT",
      OR: [
        { paymentMethod: "ONLINE", subscriptionId: null, createdAt: { lt: new Date(Date.now() - UNPAID_HOLD_MINUTES * 60_000) } },
        { paymentMethod: "ONLINE", subscriptionId: { not: null }, createdAt: { lt: new Date(Date.now() - 48 * 3600_000) } },
        { paymentMethod: "COD", paymentStatus: "ADVANCE_DUE", createdAt: { lt: new Date(Date.now() - UNPAID_HOLD_MINUTES * 60_000) } },
      ],
    },
    select: { id: true, subscriptionId: true },
    take: 50,
  });
  for (const o of stale) {
    const done = await changeOrderStatus(o.id, "CANCELLED", "system", { note: `Payment not completed within ${UNPAID_HOLD_MINUTES} minutes`, cancel: { by: "SYSTEM", reason: "UNPAID" }, silent: true }).catch(() => null);
    if (done?.status !== "CANCELLED") continue;
    // A new subscription whose first order was never paid is cancelled too, so no renewals or pay links follow.
    if (o.subscriptionId) {
      const paidBefore = await db.order.count({ where: { subscriptionId: o.subscriptionId, id: { not: o.id }, paymentStatus: "PAID" } });
      if (!paidBefore) {
        await db.subscription.updateMany({ where: { id: o.subscriptionId, status: { in: ["ACTIVE", "PAYMENT_ISSUE"] } }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: "First payment not completed" } });
      }
    }
    // "Your order wasn't placed, buy again" replaces the usual "cancelled" message (src/lib/payments/paymentRecovery.ts);
    // nothing at all when the customer has already ordered again. Other cases (subscription renewals,
    // B2B, the message turned off) get the usual one.
    const lapsed = await notifyPaymentLapsed(o.id);
    if (lapsed === "not-applicable") await notifyOrderStatus(done, "CANCELLED");
  }
}

/**
 * Records money received against a B2B order (bank transfer or credit settlement).
 * A fully paid bank-transfer order is confirmed; a fully paid credit order is marked paid.
 */
export async function recordB2BPayment(
  orderId: string,
  p: { amountPaise: number; method: string; reference: string; receivedAt: Date },
  actor: string,
) {
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { creditNotes: { select: { totalPaise: true } } } });
  if (!order.businessId) throw new Error("Not a business order");
  // Credit notes (returns, price corrections) reduce what is owed.
  const due = orderBalance(order);
  if (p.amountPaise <= 0 || p.amountPaise > due) throw new Error(`Amount must be between ₹1 and ₹${(due / 100).toFixed(2)}`);
  const paid = order.amountPaidPaise + p.amountPaise;
  const full = p.amountPaise >= due;
  await db.$transaction(async (tx) => {
    // Only applies if nobody recorded another payment since we read the order (double click, two staff).
    const r = await tx.order.updateMany({ where: { id: orderId, amountPaidPaise: order.amountPaidPaise }, data: { amountPaidPaise: paid } });
    if (r.count !== 1) throw new Error("Another payment was just recorded on this order. Reload the page and check the amount still due.");
    await tx.b2BPayment.create({ data: { ...p, businessId: order.businessId!, orderId, recordedBy: actor } });
    await tx.order.update({
      where: { id: orderId },
      data: {
        ...(full && order.status !== "PENDING_PAYMENT" ? { paymentStatus: "PAID" } : {}),
        ...(!full ? { paymentStatus: order.paymentMethod === "CREDIT" || (order.paymentMethod === "ADVANCE" && order.status !== "PENDING_PAYMENT") ? "PART_PAID" : order.paymentStatus } : {}),
        events: { create: { status: order.status, actor, note: `Payment received ₹${(p.amountPaise / 100).toFixed(2)} by ${p.method} (${p.reference})` } },
      },
    });
  });
  if (full && order.status === "PENDING_PAYMENT") {
    await changeOrderStatus(orderId, "CONFIRMED", actor, { paymentStatus: "PAID", paymentRef: p.reference, note: "Bank transfer received" });
  } else if (order.paymentMethod === "ADVANCE" && order.status === "PENDING_PAYMENT" && paid >= order.advancePaise) {
    // Advance received: confirm, and the balance falls due like a credit invoice.
    const days = (await getSettings()).b2bAdvanceBalanceDays;
    await db.order.update({ where: { id: orderId }, data: { dueDate: new Date(Date.now() + Math.max(0, days) * 86_400_000) } });
    await changeOrderStatus(orderId, "CONFIRMED", actor, { paymentStatus: "PART_PAID", paymentRef: p.reference, note: `Advance received; balance due in ${days} days` });
  }
}
