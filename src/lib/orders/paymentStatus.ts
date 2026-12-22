/**
 * Plain words for Order.paymentStatus, for staff screens and the tax invoice. The codes themselves (NOT_DUE, COD_DUE …)
 * are internal and must never be shown. The store's own pages use the translated order.payStatus strings in src/i18n.
 */
export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  PAID: "Paid",
  PENDING: "Awaiting payment",
  FAILED: "Payment failed",
  COD_DUE: "To be paid on delivery",
  NOT_DUE: "Nothing to pay",
  CREDIT_DUE: "Due on credit",
  PART_PAID: "Part paid",
  ADVANCE_DUE: "Advance due",
  ADVANCE_PAID: "Advance paid",
  REFUND_PENDING: "Refund pending",
  REFUNDED: "Refunded",
};

/** Unknown codes fall back to readable words ("SOME_CODE" → "Some code") rather than the raw code. */
export function paymentStatusLabel(code: string): string {
  return PAYMENT_STATUS_LABEL[code] ?? code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, " ");
}
