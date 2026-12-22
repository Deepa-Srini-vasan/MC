"use client";

import { rupees } from "@/lib/core/money";
import { useT } from "@/i18n/client";
import { rich } from "./cartText";

/** "Add ₹120 more to get …" with a small progress bar. */
export function OfferNudgeBar({ nudge, className = "mt-3" }: { nudge: { label: string; needPaise?: number; needQty?: number; progressPct: number }; className?: string }) {
  const t = useT();
  const pct = Math.max(4, Math.min(100, nudge.progressPct));
  const need = nudge.needQty != null ? t("cart.nudge.moreItems", { count: nudge.needQty }) : t("cart.nudge.moreAmount", { amount: rupees(nudge.needPaise ?? 0) });
  return (
    <div className={className}>
      <p className="break-words text-sm">{rich(t("cart.nudge.add"), { need: <b className="tnum">{need}</b>, label: <b className="text-grain-700">{nudge.label}</b> })}</p>
      <div className="mt-1.5 h-1.5 rounded-full bg-grain-100" role="progressbar" aria-label={t("cart.nudge.progress", { label: nudge.label })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className="h-full rounded-full bg-grain-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
