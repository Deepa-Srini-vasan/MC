import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import { ensureReferralCode, expirePoints, pointsBalance, pointsExpiringSoon } from "@/lib/marketing/loyalty";
import { tierEarnPct } from "@/lib/marketing/loyaltyTiers";
import { getSettings } from "@/lib/core/settings";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { AccountIcon } from "@/lib/content/accountIcons";
import { CopyButton } from "../CopyButton";
import { TierCard } from "../TierCard";
import { WalletCard } from "../WalletCard";
import { rich } from "../rich";
import { AccountHeading } from "../AccountHeading";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("account.dash.rewards"), robots: { index: false } };
}

/** My account → Rewards: Club points, tier, wallet & gift cards, and refer-a-friend, as a tile board. */
export default async function RewardsPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=/account/rewards");
  await expirePoints(user.id);
  const [t, locale, settings, balance, expiring, history, referralCode, referred] = await Promise.all([
    getT(),
    getLocale(),
    getSettings(),
    pointsBalance(user.id),
    pointsExpiringSoon(user.id),
    db.loyaltyEntry.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 8 }),
    ensureReferralCode(user.id),
    db.user.count({ where: { referredById: user.id } }),
  ]);
  const tierPct = tierEarnPct(user.loyaltyTier, settings);
  const earnPct = Math.round((settings.loyaltyEarnPct * tierPct) / 10) / 10;
  const tierName = t.dyn(`account.tier.names.${user.loyaltyTier}`, undefined, user.loyaltyTier.charAt(0) + user.loyaltyTier.slice(1).toLowerCase());
  const shareText = t("account.dash.shareText", { code: referralCode, amount: settings.referralFriendDiscountPaise / 100, url: process.env.SITE_URL || "https://milletsclub.in" });
  return (
    <>
      <AccountHeading icon="rewards" title={t("account.dash.rewards")} />

      {/* Points: the big golden card */}
      <section className="relative grid gap-2 overflow-hidden rounded-[28px] bg-gradient-to-br from-grain-500 via-grain-300 to-[#f6d98b] p-5 text-ink shadow-[0_18px_36px_-22px_rgba(150,100,10,.8)] sm:p-6">
        <span aria-hidden className="absolute -right-10 -top-12 h-44 w-44 rounded-full bg-white/25" />
        <span aria-hidden className="absolute -bottom-16 right-20 h-36 w-36 rounded-full bg-white/15" />
        <span className="relative flex items-center gap-2 text-xs font-bold uppercase tracking-[.18em] text-ink/70"><AccountIcon name="points" className="h-6 w-6" />{t("account.dash.points")}</span>
        <span className="tnum relative text-5xl font-bold">{balance}</span>
        <span className="relative text-sm font-semibold">{t("account.dash.pointsWorth", { balance, pct: settings.loyaltyMaxRedeemPct })}</span>
        {expiring.points > 0 && <span className="relative text-xs font-bold text-red-800">{t("account.dash.pointsExpire", { points: expiring.points, date: expiring.from ? formatDate(expiring.from, locale) : "" })}</span>}
        <span className="relative text-xs text-ink/70">{tierPct > 100 ? t("account.dash.earnTier", { pct: earnPct, mult: tierPct / 100, tier: tierName }) : t("account.dash.earn", { pct: earnPct })}</span>
      </section>

      <div className="acct-cards grid items-stretch gap-6 md:grid-cols-2">
        <TierCard userId={user.id} />
        <WalletCard userId={user.id} />
        <div className="acct-panel grid gap-3">
          <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-ink-soft"><AccountIcon name="refer" className="h-6 w-6" />{t("account.dash.refer")}</span>
          <p className="text-sm">{rich(t("account.dash.referText"), {
            off: <b>{t("account.dash.referOff", { amount: settings.referralFriendDiscountPaise / 100 })}</b>,
            points: <b>{t("account.dash.referPoints", { count: settings.referrerRewardPoints })}</b>,
          })}</p>
          <div className="flex flex-wrap items-center gap-2"><span className="rounded-xl border-2 border-dashed border-leaf-500 bg-leaf-50 px-3 py-1.5 font-mono font-bold tracking-wider">{referralCode}</span><CopyButton text={shareText} /></div>
          {referred > 0 && <span className="text-xs text-ink-soft">{t("account.dash.friendsJoined", { count: referred })}</span>}
        </div>
        {history.length > 0 && (
          <div className="acct-panel grid gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-ink-soft">{t("account.dash.points")}</span>
            <ul className="grid gap-1.5 text-sm">
              {history.map((h) => (
                <li key={h.id} className="flex justify-between gap-2 border-t border-line pt-1.5 first:border-0 first:pt-0"><span className="min-w-0 text-ink-soft">{h.note ?? h.type}</span><span className={`tnum font-bold ${h.points < 0 ? "text-ink-soft" : "text-leaf-700"}`}>{h.points > 0 ? "+" : ""}{h.points}</span></li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </>
  );
}
