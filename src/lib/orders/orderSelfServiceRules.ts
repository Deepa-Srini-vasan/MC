/**
 * Customer self-service on an order (cancel, change delivery address): the pure rules, shared by
 * the store pages, src/lib/orders/orderSelfService.ts and the admin pages. No database here, so
 * src/lib/orders/orderSelfService.test.ts runs without one.
 */
import { amountReceived } from "@/app/admin/(panel)/orders/helpers";

/** Customers may cancel or change the address only before the order is packed. */
export const SELF_SERVICE_STATUSES = ["PENDING_PAYMENT", "COD_CONFIRM", "CONFIRMED"];

/** Reasons a customer can pick when cancelling (staff pick from the same list). */
export const CANCEL_REASONS = ["MISTAKE", "FOUND_CHEAPER", "TOO_SLOW", "CHANGE_ITEMS", "OTHER"] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

/** Admin labels (the storefront uses order.self.reason.* in the dictionaries). UNPAID is set by the 30-minute expiry, DUPLICATE by staff "Cancel this duplicate". */
export const CANCEL_REASON_LABEL: Record<string, string> = {
  MISTAKE: "Ordered by mistake",
  FOUND_CHEAPER: "Found it cheaper elsewhere",
  TOO_SLOW: "Delivery too slow",
  CHANGE_ITEMS: "Wants to change items",
  OTHER: "Other",
  UNPAID: "Payment not completed (automatic)",
  DUPLICATE: "Duplicate order (staff)",
  MERGED: "Merged into another order (staff)",
  COD_UNCONFIRMED: "COD not confirmed in time (automatic)",
  COD_DECLINED: "Customer said no to COD confirmation (WhatsApp)",
};
export const CANCELLED_BY_LABEL: Record<string, string> = { CUSTOMER: "Customer", STAFF: "Staff", SYSTEM: "Automatic" };

export const isCancelReason = (r: string): r is CancelReason => (CANCEL_REASONS as readonly string[]).includes(r);

type OrderState = {
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  channel?: string | null;
  awb?: string | null;
  shipmentId?: string | null;
  shippedAt?: Date | null;
};

/** Business (B2B) and credit orders are handled by our team: the customer is asked to contact us. */
export const isBusinessOrder = (o: Pick<OrderState, "channel" | "paymentMethod" | "paymentStatus">) =>
  o.channel === "B2B" || o.paymentMethod === "CREDIT" || o.paymentStatus === "CREDIT_DUE";

/**
 * Why the customer can't do it themselves (null = allowed).
 * OFF: turned off in Settings · BUSINESS: contact us · PACKED: packed or on its way (refuse delivery
 * or return after delivery) · SHIPMENT: a courier booking already exists · CLOSED: cancelled, delivered…
 */
export type SelfServiceBlock = "OFF" | "BUSINESS" | "PACKED" | "SHIPMENT" | "CLOSED";

export function cancelBlock(o: OrderState, enabled: boolean): SelfServiceBlock | null {
  if (!enabled) return "OFF";
  if (SELF_SERVICE_STATUSES.includes(o.status)) return isBusinessOrder(o) ? "BUSINESS" : null;
  return ["PACKED", "SHIPPED"].includes(o.status) ? "PACKED" : "CLOSED";
}

export function addressChangeBlock(o: OrderState, enabled: boolean): SelfServiceBlock | null {
  const b = cancelBlock(o, enabled);
  if (b) return b;
  if (o.awb || o.shipmentId || o.shippedAt) return "SHIPMENT";
  return null;
}

type MoneyState = {
  paymentMethod: string;
  paymentStatus: string;
  totalPaise: number;
  amountPaidPaise: number;
  walletPaise: number;
  refundedPaise: number;
  codAdvancePaise: number;
  codAdvancePaid: boolean;
};

/**
 * What a cancellation would owe back (mirrors changeOrderStatus in src/lib/orders/orders.ts: paid online,
 * paid in full from the wallet, or a paid partial-COD advance → REFUND_PENDING). Money only spent
 * from the wallet on an otherwise unpaid order goes straight back as SPEND_REVERSAL and is not
 * counted here. `originalPaise` is the part that could go back to the original payment (the wallet
 * part always goes back to the wallet); when it is 0 there is nothing to choose.
 */
export function refundOnCancel(o: MoneyState): { totalPaise: number; walletPartPaise: number; originalPaise: number } {
  const owes = ["PAID", "PART_PAID"].includes(o.paymentStatus) || (o.paymentMethod === "COD" && o.codAdvancePaid);
  if (!owes) return { totalPaise: 0, walletPartPaise: 0, originalPaise: 0 };
  const total = Math.max(0, amountReceived(o) - o.refundedPaise);
  const walletPart = Math.min(total, o.walletPaise);
  return { totalPaise: total, walletPartPaise: walletPart, originalPaise: total - walletPart };
}

/** GST place of supply is the delivery state, so a new address must be in the same state. */
export const sameState = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Why a new delivery address is refused (null = fine). */
export type AddressRefusal = "STATE" | "PINCODE" | "COD" | "CHARGE";

export function addressRefusal(
  order: { shipState: string; shippingPaise: number; paymentMethod: string },
  next: { state: string },
  pin: { serviceable: boolean; codAllowed: boolean },
  /** The delivery charge the order would have at the new address. */
  newShippingPaise: number,
): AddressRefusal | null {
  if (!sameState(order.shipState, next.state)) return "STATE";
  if (!pin.serviceable) return "PINCODE";
  if (order.paymentMethod === "COD" && !pin.codAllowed) return "COD";
  if (newShippingPaise !== order.shippingPaise) return "CHARGE";
  return null;
}
