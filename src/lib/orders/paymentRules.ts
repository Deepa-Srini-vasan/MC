/** Payment decisions for orders (pure; used by ./orders and its tests). */

/** WALLET: paid in full from the customer's store wallet at checkout (prepaid, confirmed at once). */
export type PaymentMethod = "ONLINE" | "COD" | "CREDIT" | "BANK_TRANSFER" | "WALLET" | "ADVANCE";

const INITIAL: Record<PaymentMethod, { status: string; paymentStatus: string }> = {
  ONLINE: { status: "PENDING_PAYMENT", paymentStatus: "PENDING" },
  BANK_TRANSFER: { status: "PENDING_PAYMENT", paymentStatus: "PENDING" },
  COD: { status: "COD_CONFIRM", paymentStatus: "COD_DUE" },
  CREDIT: { status: "CONFIRMED", paymentStatus: "CREDIT_DUE" },
  WALLET: { status: "CONFIRMED", paymentStatus: "PAID" },
  ADVANCE: { status: "PENDING_PAYMENT", paymentStatus: "ADVANCE_DUE" },
};

/** Where a new order starts. An online order with nothing to pay is confirmed at once: a gateway can't charge ₹0, so it would wait and then be cancelled. */
export function initialPayment(method: PaymentMethod, o: { totalPaise: number; partialCod: boolean }) {
  if (o.partialCod) return { status: "PENDING_PAYMENT", paymentStatus: "ADVANCE_DUE" };
  if (method === "ONLINE" && o.totalPaise === 0) return { status: "CONFIRMED", paymentStatus: "PAID" };
  return INITIAL[method];
}

/**
 * Gateway money that arrives after the order was cancelled as unpaid (an old payment tab): what to store so staff
 * see it is owed back. Covers online orders and the advance on partial-COD orders. null = not such a payment.
 */
export function latePayment(o: { status: string; paymentMethod: string; paymentStatus: string; codAdvancePaise: number; codAdvancePaid: boolean }, paymentRef: string) {
  if (o.status !== "CANCELLED" || !["FAILED", "PENDING"].includes(o.paymentStatus)) return null;
  if (o.paymentMethod === "ONLINE") return { paymentStatus: "REFUND_PENDING", paymentRef };
  if (o.paymentMethod === "COD" && o.codAdvancePaise > 0 && !o.codAdvancePaid) {
    return { paymentStatus: "REFUND_PENDING", codAdvancePaid: true, codAdvanceRef: paymentRef, amountPaidPaise: { increment: o.codAdvancePaise } };
  }
  return null;
}
