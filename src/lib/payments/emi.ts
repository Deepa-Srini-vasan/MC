/**
 * EMI / Pay Later display (pure, no database: client components import it; tested by src/lib/payments/emi.test.ts).
 * The store only shows estimates. Razorpay's checkout offers the real card EMI, cardless EMI and Pay Later
 * options when they are turned on for your Razorpay account; the customer's bank or lender sets the final
 * rate. Settings: emiOn, emiMinPaise, emiRatePct, payLaterOn (Admin → Settings).
 */
export const EMI_TENURES = [3, 6, 9, 12] as const;

export type EmiConfig = {
  on: boolean;
  /** Smallest amount EMI is shown for (Razorpay card EMI starts at ₹3,000 for most banks). */
  minPaise: number;
  /** Annual interest used for the estimate. */
  ratePct: number;
  payLater: boolean;
};

export const emiConfigFrom = (s: { emiOn: number; emiMinPaise: number; emiRatePct: number; payLaterOn: number }): EmiConfig => ({
  on: s.emiOn > 0,
  minPaise: Math.max(100_000, Math.round(s.emiMinPaise) || 0),
  ratePct: Math.min(48, Math.max(0, Number(s.emiRatePct) || 0)),
  payLater: s.payLaterOn > 0,
});

/** Monthly instalment (reducing balance), rounded up to the next rupee, in paise. */
export function monthlyEmi(principalPaise: number, annualPct: number, months: number): number {
  if (principalPaise <= 0 || months <= 0) return 0;
  const r = annualPct / 12 / 100;
  const raw = r === 0 ? principalPaise / months : (principalPaise * r * (1 + r) ** months) / ((1 + r) ** months - 1);
  return Math.ceil(raw / 100) * 100;
}

export type EmiPlan = { months: number; monthlyPaise: number; interestPaise: number };

/** The plans to show for an amount, shortest first; empty when EMI is off or the amount is too small. */
export function emiPlans(amountPaise: number, cfg: EmiConfig): EmiPlan[] {
  if (!cfg.on || amountPaise < cfg.minPaise) return [];
  return EMI_TENURES.map((months) => {
    const monthlyPaise = monthlyEmi(amountPaise, cfg.ratePct, months);
    return { months, monthlyPaise, interestPaise: Math.max(0, monthlyPaise * months - amountPaise) };
  });
}

/** The lowest monthly figure ("EMI from ₹X/month"), or null. */
export function emiFrom(amountPaise: number, cfg: EmiConfig): number | null {
  const plans = emiPlans(amountPaise, cfg);
  return plans.length ? Math.min(...plans.map((p) => p.monthlyPaise)) : null;
}
