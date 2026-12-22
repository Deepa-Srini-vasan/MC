"use client";

import { useT } from "@/i18n/client";
import { rupees } from "@/lib/core/money";
import { emiPlans, type EmiConfig } from "@/lib/payments/emi";

/** "EMI from ₹X/month" with a plans table, and a Pay Later line (product page). Nothing when neither applies. */
export function EmiNote({ amountPaise, cfg }: { amountPaise: number; cfg: EmiConfig }) {
  const t = useT();
  const plans = emiPlans(amountPaise, cfg);
  if (!plans.length && !cfg.payLater) return null;
  const from = plans.length ? Math.min(...plans.map((p) => p.monthlyPaise)) : 0;
  return (
    <div className="grid gap-1 text-sm">
      {plans.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer list-none text-ink">
            <b className="tnum">{t("product.buyBox.emiFrom", { amount: rupees(from) })}</b>{" "}
            <span className="text-leaf-700 underline">{t("product.buyBox.emiPlans")}</span>
          </summary>
          <div className="mt-2 rounded-lg border border-line p-3">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-line">
                {plans.map((p) => (
                  <tr key={p.months}>
                    <td className="py-1.5">{t("product.buyBox.emiMonths", { count: p.months })}</td>
                    <td className="tnum py-1.5 text-right font-semibold">{t("product.buyBox.emiPerMonth", { amount: rupees(p.monthlyPaise) })}</td>
                    <td className="tnum py-1.5 pl-3 text-right text-xs text-ink-soft">{t("product.buyBox.emiInterest", { amount: rupees(p.interestPaise) })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-ink-soft">{t("product.buyBox.emiNote", { rate: cfg.ratePct })}</p>
          </div>
        </details>
      )}
      {cfg.payLater && <p className="text-xs text-ink-soft">{t("product.buyBox.payLater")}</p>}
    </div>
  );
}
