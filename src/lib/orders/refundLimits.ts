import { rupees } from "@/lib/core/money";

/** Who may record refunds (money, wallet or points): not Warehouse, Sales or Delivery. */
export const canRefund = (role: string) => ["ADMIN", "MANAGER", "ACCOUNTS", "SUPPORT"].includes(role);
/** Accounts staff see orders for invoices, payments and refunds, but don't pack, ship or cancel them. */
export const canWorkOrders = (role: string) => role !== "ACCOUNTS";
/** Approving businesses and pricing quotes is for sales and managers, not Accounts. */
export const canDecideB2B = (role: string) => role !== "ACCOUNTS";
export const NO_ORDER_WORK = "Accounts staff can't change an order's status. Ask a manager or the warehouse team.";

/**
 * Per-role refund limits (QA-163): Support staff may refund at most Settings → supportRefundMaxPaise per order
 * (all refunds on the order together); 0 means no limit. Other roles with access to orders have no limit here.
 */
export function refundLimitFor(role: string, s: { supportRefundMaxPaise: number }): number | null {
  if (role === "SUPPORT" && s.supportRefundMaxPaise > 0) return s.supportRefundMaxPaise;
  return null;
}

export const refundLimitMessage = (capPaise: number, alreadyPaise: number) =>
  `Support staff can refund up to ${rupees(capPaise)} on an order${alreadyPaise ? ` (${rupees(alreadyPaise)} already refunded)` : ""}. Ask a manager or admin for more.`;
