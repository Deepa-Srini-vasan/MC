import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { checkPincode } from "@/lib/shipping/shipping";
import { shippingRuleFor, shippingTerms } from "@/lib/shipping/shippingRules";
import { changeOrderStatus, StatusMoveError } from "@/lib/orders/orders";
import { applyOrderRefund } from "@/lib/orders/refunds";
import { scoreCod } from "@/lib/orders/codRisk";
import { isLocalPincode } from "@/lib/shipping/localBooking";
import { deliveryModeChangeRefused } from "@/lib/shipping/localSlots";
import { refundable } from "@/app/admin/(panel)/orders/helpers";
import {
  CANCEL_REASON_LABEL, SELF_SERVICE_STATUSES, addressChangeBlock, addressRefusal, cancelBlock, isCancelReason, refundOnCancel,
  type AddressRefusal, type SelfServiceBlock,
} from "@/lib/orders/orderSelfServiceRules";

/**
 * Customer self-service before packing: cancel an order, or change its delivery address.
 * Rules live in ./orderSelfServiceRules.ts. Called from the store's server actions
 * (src/app/(store)/order/[number]/selfActions.ts) after the session and rate-limit checks;
 * history lines use actor "customer" (logActivity is for staff).
 */

export type CancelOutcome =
  | { ok: true; number: string; outcome: "CANCELLED" | "WALLET_REFUNDED" | "REFUND_PENDING"; refundPaise: number }
  | { ok: false; code: "NOT_FOUND" | "REASON" | "REFUND_CHOICE" | SelfServiceBlock };

export async function customerCancelOrder(
  userId: string,
  number: string,
  input: { reason: string; note?: string | null; refundTo?: string | null },
): Promise<CancelOutcome> {
  const order = await db.order.findFirst({ where: { number, userId } });
  if (!order) return { ok: false, code: "NOT_FOUND" };
  const settings = await getSettings();
  const block = cancelBlock(order, settings.customerCancelOn === 1);
  if (block) return { ok: false, code: block };
  if (!isCancelReason(input.reason)) return { ok: false, code: "REASON" };
  const note = input.note?.trim().slice(0, 300) || null;

  // Money received: the customer picks the wallet (instant) or the original payment (staff, 5–7 days).
  // With nothing paid outside the wallet there is nothing to choose: it goes back to the wallet.
  const refund = refundOnCancel(order);
  let refundTo: "WALLET" | "ORIGINAL" | null = null;
  if (refund.totalPaise > 0) {
    if (refund.originalPaise === 0) refundTo = "WALLET";
    else if (input.refundTo === "WALLET" || input.refundTo === "ORIGINAL") refundTo = input.refundTo;
    else return { ok: false, code: "REFUND_CHOICE" };
  }

  try {
    // onlyFrom is checked inside the transaction, so an order packed a moment ago is never cancelled here.
    await changeOrderStatus(order.id, "CANCELLED", "customer", {
      note: `Cancelled by customer · ${CANCEL_REASON_LABEL[input.reason]}${note ? ` · “${note}”` : ""}${refundTo === "WALLET" ? " · refund to store wallet" : refundTo === "ORIGINAL" ? " · refund to original payment" : ""}`,
      onlyFrom: SELF_SERVICE_STATUSES,
      cancel: { by: "CUSTOMER", reason: input.reason, note, refundTo },
    });
  } catch (e) {
    if (e instanceof StatusMoveError || (e instanceof Error && e.message.startsWith("Cannot move order"))) {
      const now = await db.order.findUnique({ where: { id: order.id } });
      return { ok: false, code: (now && cancelBlock(now, true)) || "CLOSED" };
    }
    throw e;
  }

  const after = await db.order.findUniqueOrThrow({ where: { id: order.id } });
  if (after.paymentStatus !== "REFUND_PENDING") return { ok: true, number, outcome: "CANCELLED", refundPaise: 0 };
  if (refundTo !== "WALLET") return { ok: true, number, outcome: "REFUND_PENDING", refundPaise: refund.totalPaise };
  const refunded = await refundCancelledOrderToWallet(order.id);
  // If the instant refund failed, the order waits in REFUND_PENDING for staff (noted in its history).
  return refunded > 0 ? { ok: true, number, outcome: "WALLET_REFUNDED", refundPaise: refunded } : { ok: true, number, outcome: "REFUND_PENDING", refundPaise: refund.totalPaise };
}

/**
 * Instant refund of a customer-cancelled order to the store wallet, through the same code as the
 * staff refund form (src/lib/orders/refunds.ts): REFUND wallet entry for everything received (wallet part
 * included), CANCELLATION credit note for the whole invoice, order → Refunded, WhatsApp. Returns the
 * amount refunded, or 0 when nothing was left (already refunded: never twice).
 */
export async function refundCancelledOrderToWallet(orderId: string): Promise<number> {
  const o = await db.order.findUnique({ where: { id: orderId } });
  if (!o || o.status !== "CANCELLED" || o.paymentStatus !== "REFUND_PENDING" || o.cancelRefundTo !== "WALLET") return 0;
  const left = refundable(o);
  if (left <= 0) return 0;
  const r = await applyOrderRefund("customer", {
    orderId, amountPaise: left, method: "WALLET", reference: "", moveStatus: true, context: "customer chose instant refund to wallet on cancelling",
  });
  if (r.error) {
    console.error(`wallet refund on cancel failed for ${o.number}: ${r.error}`);
    await db.orderEvent.create({ data: { orderId, status: "CANCELLED", actor: "system", note: `Instant wallet refund could not be completed (${r.error}). Refund by hand.` } });
    return 0;
  }
  return left;
}

export type ShipAddress = { name: string; phone: string; line1: string; line2?: string | null; city: string; state: string; pincode: string };

export type AddressOutcome = { ok: true } | { ok: false; code: "NOT_FOUND" | "SAME" | "RISK" | "CHANGED" | SelfServiceBlock | AddressRefusal };

export async function customerChangeAddress(userId: string, number: string, a: ShipAddress): Promise<AddressOutcome> {
  const order = await db.order.findFirst({ where: { number, userId } });
  if (!order) return { ok: false, code: "NOT_FOUND" };
  const settings = await getSettings();
  const block = addressChangeBlock(order, settings.customerAddressChangeOn === 1);
  if (block) return { ok: false, code: block };

  const same =
    order.shipName === a.name && order.shipPhone === a.phone && order.shipLine1 === a.line1 && (order.shipLine2 ?? "") === (a.line2 ?? "") &&
    order.shipCity === a.city && order.shipState === a.state && order.shipPincode === a.pincode;
  if (same) return { ok: false, code: "SAME" };

  const pin = await checkPincode(a.pincode);
  // Location-based shipping rules (src/lib/shipping/shippingRules.ts): under the same rule (or none) the charge is the
  // order's own. Under a different rule, work out that rule's charge on the same goods; a different charge
  // is refused below like any other. Local delivery orders keep their own fee (checked separately).
  let newShippingPaise = order.shippingPaise;
  if (order.deliveryMode !== "LOCAL") {
    const [oldRule, newRule] = await Promise.all([shippingRuleFor(order.shipPincode, order.shipState), shippingRuleFor(a.pincode, a.state)]);
    if ((oldRule?.id ?? null) !== (newRule?.id ?? null)) {
      const t = shippingTerms(newRule, { feePaise: settings.shippingFeePaise, freeAbovePaise: settings.freeShippingAbovePaise });
      newShippingPaise = order.subtotalPaise - order.discountPaise >= t.freeAbovePaise ? 0 : t.feePaise;
    }
  }
  const refusal = addressRefusal(order, a, pin, newShippingPaise);
  if (refusal) return { ok: false, code: refusal };
  // Our own riders vs the courier: a different delivery method (and charge), refused like a different charge.
  if (deliveryModeChangeRefused(order, a.pincode, await isLocalPincode(a.pincode, settings))) return { ok: false, code: "CHARGE" };

  // COD: score the new address the same way as at checkout; a score that would have turned COD off is refused.
  let risk: { riskScore: number; riskFlags: string | null } | null = null;
  if (order.paymentMethod === "COD") {
    const r = await scoreCod({ userId, phone: a.phone, pincode: a.pincode, totalPaise: order.totalPaise, address: a, settings, excludeOrderId: order.id });
    if (r.blocked) return { ok: false, code: "RISK" };
    risk = { riskScore: r.score, riskFlags: r.flags.join(",") || null };
  }

  const changed = await db.$transaction(async (tx) => {
    // Guarded: only while not packed and no courier booking exists (staff may be packing right now).
    const res = await tx.order.updateMany({
      where: { id: order.id, status: { in: SELF_SERVICE_STATUSES }, awb: null, shipmentId: null, shippedAt: null },
      data: {
        shipName: a.name, shipPhone: a.phone, shipLine1: a.line1, shipLine2: a.line2 || null, shipCity: a.city, shipState: a.state, shipPincode: a.pincode,
        addressChangedAt: new Date(),
        ...(risk ?? {}),
      },
    });
    if (res.count !== 1) return false;
    await tx.orderEvent.create({ data: { orderId: order.id, status: order.status, actor: "customer", note: "Delivery address changed by customer" } });
    return true;
  });
  return changed ? { ok: true } : { ok: false, code: "CHANGED" };
}
