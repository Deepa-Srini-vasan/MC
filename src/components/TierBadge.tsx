"use client";

import { useT } from "@/i18n/client";

const STYLE: Record<string, string> = {
  MEMBER: "bg-line text-ink-soft",
  SILVER: "bg-sky-100 text-ink",
  GOLD: "bg-grain-100 text-grain-700",
  PLATINUM: "bg-lilac-100 text-ink",
};
// Kept here (not imported from src/lib/marketing/loyaltyTiers, which uses the database) so this can be a client component.
const TIER_LABEL: Record<string, string> = { MEMBER: "Member", SILVER: "Silver", GOLD: "Gold", PLATINUM: "Platinum" };
const ICON: Record<string, string> = { MEMBER: "", SILVER: "✦", GOLD: "★", PLATINUM: "♛" };

/** Small pill showing a loyalty tier (storefront and admin; the admin has no I18nProvider, so it stays English). */
export function TierBadge({ tier, className = "" }: { tier: string; className?: string }) {
  const tr = useT();
  const t = tier in TIER_LABEL ? tier : "MEMBER";
  return (
    <span className={`pill gap-1 ${STYLE[t]} ${className}`}>
      {ICON[t] && <span aria-hidden>{ICON[t]}</span>}
      {tr.dyn(`account.tier.names.${t}`, undefined, TIER_LABEL[t])}
    </span>
  );
}
