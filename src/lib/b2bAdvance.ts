/**
 * Part-advance payment for business orders (QA-021): the business pays Settings → b2bAdvancePct of the order by
 * bank transfer; once that is recorded the order is confirmed and the balance is due within
 * Settings → b2bAdvanceBalanceDays (the overdue reminders and statement cover it like a credit invoice).
 */
/** The advance for an order total, rounded up to the next whole rupee and never more than the total. */
export function advanceFor(totalPaise: number, pct: number) {
  if (!(pct > 0 && pct < 100) || totalPaise <= 0) return 0;
  return Math.min(totalPaise, Math.ceil((totalPaise * pct) / 100 / 100) * 100);
}

/** Business orders that carry a balance on terms (credit, or the rest after an advance). */
export const TERMS_METHODS = ["CREDIT", "ADVANCE"] as const;
