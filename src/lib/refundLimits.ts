import { rupees } from "./money";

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
