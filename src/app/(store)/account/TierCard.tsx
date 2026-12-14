import { rupees } from "@/lib/money";
import { getSettings, type StoreSettings } from "@/lib/settings";
import { TIER_LABEL, tierEarnPct, tierFreeShippingAbove, tierProgress, type Tier } from "@/lib/loyaltyTiers";
import { TierBadge } from "@/components/TierBadge";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import type { TFn } from "@/i18n/core";
import type { TKey } from "@/i18n/types";
import { rich } from "./rich";

/** Tier benefits in the visitor's language (same rules as tierBenefits in src/lib/loyaltyTiers.ts). */
function perksFor(tier: Tier, s: StoreSettings, t: TFn<TKey>): string[] {
  const out: string[] = [];
  const earn = tierEarnPct(tier, s);
  if (earn > 100) out.push(t("account.tier.perks.points", { mult: earn / 100 }));
  const ship = tierFreeShippingAbove(tier, s);
  if (ship === 0) out.push(t("account.tier.perks.freeAll"));
  else if (ship < s.freeShippingAbovePaise) out.push(t("account.tier.perks.freeAbove", { amount: Math.round(ship / 100) }));
  if (tier !== "MEMBER") out.push(t("account.tier.perks.early"));
  return out;
}

/** Account page: the customer's loyalty tier, benefits and progress to the next tier. */
export async function TierCard({ userId }: { userId: string }) {
  const [s, t, locale] = await Promise.all([getSettings(), getT(), getLocale()]);
  const p = await tierProgress(userId, s);
  const name = (tier: Tier) => t.dyn(`account.tier.names.${tier}`, undefined, TIER_LABEL[tier]);
  const perks = perksFor(p.tier, s, t);
  const nextPerks = p.next ? perksFor(p.next, s, t) : [];
  return (
    <section className="card grid gap-3 p-5" aria-labelledby="tier-h">
      <div className="flex items-center justify-between gap-2">
        <h2 id="tier-h" className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icons/badge-crown.webp" alt="" className="h-6 w-6 object-contain" />{t("account.tier.title")}</h2>
        <TierBadge tier={p.tier} />
      </div>
      <p className="text-sm">
        {rich(t("account.tier.youAre"), { tier: <b>{name(p.tier)}</b>, spend: <b className="tnum">{rupees(p.spendPaise)}</b> })}
      </p>
      {perks.length > 0 ? (
        <ul className="grid gap-1 text-sm">
          {perks.map((b) => <li key={b} className="flex gap-2"><span aria-hidden className="text-leaf-700">✓</span>{b}</li>)}
        </ul>
      ) : (
        <p className="text-sm text-ink-soft">{t("account.tier.noPerks")}</p>
      )}
      {p.next ? (
        <div className="grid gap-1.5 border-t border-line pt-3">
          <div
            className="h-2.5 overflow-hidden rounded-full bg-line"
            role="progressbar"
            aria-label={t("account.tier.progressAria", { tier: name(p.next) })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={p.pct}
          >
            <div className="h-full rounded-full bg-leaf-600" style={{ width: `${p.pct}%` }} />
          </div>
          <p className="text-sm">
            {rich(t(p.hasSpend ? "account.tier.spendMoreBy" : "account.tier.spendMoreYear"), {
              amount: <b className="tnum">{rupees(p.needPaise)}</b>,
              date: <b>{formatDate(p.byDate, locale)}</b>,
              tier: <b>{name(p.next)}</b>,
            })}
          </p>
          {nextPerks.length > 0 && <p className="text-xs text-ink-soft">{t("account.tier.nextGets", { tier: name(p.next), perks: nextPerks.join(" · ") })}</p>}
        </div>
      ) : (
        <p className="border-t border-line pt-3 text-sm text-leaf-800">{t("account.tier.top")}</p>
      )}
      <p className="text-xs text-ink-faint">{t("account.tier.note")}</p>
    </section>
  );
}
