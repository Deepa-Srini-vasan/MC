/** Small order rules shared by the order pages and src/app/admin/orderActions.ts. */

/** Shipping details can be changed until the parcel is handed to the courier. */
export const ADDRESS_EDITABLE = ["PENDING_PAYMENT", "COD_CONFIRM", "CONFIRMED", "PACKED"];

const PAID_STATUSES = ["PAID", "REFUND_PENDING", "REFUNDED"];

/** Money actually received for the order (B2B part payments count as received). */
export function amountReceived(o: { totalPaise: number; amountPaidPaise: number; paymentStatus: string; paymentMethod?: string; codAdvancePaise?: number }) {
  // Partial COD: until the balance is collected (PAID on delivery), only the advance was received.
  if (o.paymentMethod === "COD" && (o.codAdvancePaise ?? 0) > 0 && o.paymentStatus !== "PAID" && o.paymentStatus !== "REFUNDED") return Math.min(o.totalPaise, o.amountPaidPaise);
  return Math.min(o.totalPaise, Math.max(o.amountPaidPaise, PAID_STATUSES.includes(o.paymentStatus) ? o.totalPaise : 0));
}

/** How much can still be refunded: what was received, less what has already gone back. */
export function refundable(o: { totalPaise: number; amountPaidPaise: number; paymentStatus: string; refundedPaise: number; paymentMethod?: string; codAdvancePaise?: number }) {
  return Math.max(0, amountReceived(o) - o.refundedPaise);
}

export const REFUND_METHODS = ["GATEWAY_AUTO", "UPI", "Bank transfer", "Payment gateway", "Cash", "Store credit", "WALLET"] as const;

/** How each refund method reads on screen and in the order history (the value is what is stored). */
export const REFUND_METHOD_LABEL: Record<string, string> = {
  WALLET: "Store wallet (instant)",
  GATEWAY_AUTO: "Back to card / UPI via gateway (automatic)",
  "Payment gateway": "Payment gateway (done by hand in the dashboard)",
};
export const refundMethodLabel = (m: string) => REFUND_METHOD_LABEL[m] ?? m;
/** Methods that need no UTR / transaction reference. */
export const REFUND_NO_REFERENCE = ["Cash", "WALLET", "GATEWAY_AUTO"];

/** Notes written by recordRefund start with this, so the history can be picked out of order events. */
export const REFUND_NOTE_PREFIX = "Refund ₹";

/** Statuses that have a WhatsApp message in src/lib/messaging/notify.ts (STATUS_MESSAGES). */
export const CUSTOMER_MESSAGE_STATUSES = ["CONFIRMED", "COD_CONFIRM", "PACKED", "SHIPPED", "DELIVERED", "CANCELLED", "RTO", "REFUNDED"];
