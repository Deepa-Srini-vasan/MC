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
