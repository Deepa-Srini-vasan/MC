import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { getSettings } from "@/lib/core/settings";
import { TIERS, TIER_LABEL, isTier, nextTier, rollingSpendByUser, tierBenefits, tierEarnPct, tierFreeShippingAbove, tierThresholds, type Tier } from "@/lib/marketing/loyaltyTiers";
import { TierBadge } from "@/components/TierBadge";
import { pageGuard } from "../guard";
import { InvForm } from "../inventory/InvForm";
import { recalculateAllTiers } from "../../loyaltyActions";

export const metadata = { title: "Loyalty tiers" };
export const dynamic = "force-dynamic";

/** Customers within this share of the next tier's spend are listed as "close". */
const CLOSE_PCT = 20;

export default async function LoyaltyPage() {
  await pageGuard("customers");
  const s = await getSettings();
  const thresholds = tierThresholds(s);
  const [counts, spendOf] = await Promise.all([
    db.user.groupBy({ by: ["loyaltyTier"], where: { role: "CUSTOMER" }, _count: { _all: true } }),
    rollingSpendByUser(),
  ]);
  const countOf = (t: Tier) => counts.filter((c) => (isTier(c.loyaltyTier) ? c.loyaltyTier : "MEMBER") === t).reduce((n, c) => n + c._count._all, 0);
  const people = spendOf.size
    ? await db.user.findMany({ where: { id: { in: [...spendOf.keys()] }, role: "CUSTOMER" }, select: { id: true, name: true, phone: true, loyaltyTier: true, marketingOptOut: true } })
    : [];
  const rows = people.map((p) => ({ ...p, tier: (isTier(p.loyaltyTier) ? p.loyaltyTier : "MEMBER") as Tier, spend: spendOf.get(p.id) ?? 0 }));

  const close = rows
    .map((r) => {
      const next = nextTier(r.tier);
      if (!next) return null;
      const target = thresholds[next];
      const need = target - r.spend;
      return need > 0 && r.spend >= target * (1 - CLOSE_PCT / 100) ? { ...r, next, need } : null;
    })
    .filter((r): r is NonNullable<typeof r> => !!r)
    .sort((a, b) => a.need - b.need)
    .slice(0, 50);
  const top = [...rows].sort((a, b) => b.spend - a.spend).slice(0, 20);

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="page-title">Loyalty tiers</h1>
          <p className="text-sm text-ink-soft">Tiers come from each customer&apos;s delivered retail spend in the last 12 months (refunds taken off). They update on delivery, on refund and every night, so tiers drop as old orders age out.</p>
        </div>
        <InvForm action={recalculateAllTiers} submitLabel="Recalculate all now" pendingLabel="Recalculating…" buttonClass="btn-ghost" className="flex flex-wrap items-center gap-2" />
      </div>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Customers per tier">
        {TIERS.map((t) => (
          <div key={t} className="card p-4">
            <TierBadge tier={t} />
            <p className="tnum mt-2 text-2xl font-bold">{countOf(t)}</p>
            <p className="text-xs text-ink-soft">customer{countOf(t) === 1 ? "" : "s"}</p>
          </div>
        ))}
      </section>

      <section className="card overflow-x-auto" aria-labelledby="rules-h">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5">
          <h2 id="rules-h" className="font-bold">Thresholds and benefits</h2>
          <Link href="/admin/settings#tierSilverPaise" className="text-sm font-semibold text-leaf-700 hover:underline">Change in Settings →</Link>
        </div>
        <table className="mt-3 w-full min-w-[640px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-5 py-2">Tier</th><th className="text-right">12-month spend</th><th className="pl-4">Points earned</th><th>Free delivery</th><th className="px-5">What customers see</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {TIERS.map((t) => {
              const ship = tierFreeShippingAbove(t, s);
              const earn = tierEarnPct(t, s);
              return (
                <tr key={t}>
                  <td className="px-5 py-2.5"><TierBadge tier={t} /></td>
                  <td className="tnum text-right">{t === "MEMBER" ? "Everyone" : `${rupees(thresholds[t])}+`}</td>
                  <td className="tnum pl-4">{earn / 100}× ({((s.loyaltyEarnPct * earn) / 100).toFixed(1).replace(/\.0$/, "")}% back)</td>
                  <td className="tnum">{ship === 0 ? "Every order" : `Above ${rupees(ship)}`}</td>
                  <td className="px-5 text-ink-soft">{tierBenefits(t, s).join(" · ") || "Standard Club benefits"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card overflow-x-auto" aria-labelledby="close-h">
          <div className="px-5 pt-5">
            <h2 id="close-h" className="font-bold">Close to the next tier</h2>
            <p className="text-xs text-ink-soft">Within {CLOSE_PCT}% of the next tier&apos;s spend. Good people to send an offer to.</p>
          </div>
          <table className="mt-3 w-full min-w-[460px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
              <tr><th className="px-5 py-2">Customer</th><th>Now</th><th className="text-right">Spend</th><th className="px-5 text-right">Needs</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {close.map((r) => (
                <tr key={r.id} className="hover:bg-leaf-50">
                  <td className="px-5 py-2.5">
                    <Link href={`/admin/customers/${r.id}`} className="font-semibold text-leaf-700 hover:underline">{r.name ?? r.phone}</Link>
                    {r.marketingOptOut && <span className="pill ml-2 bg-line text-ink-soft">Opted out</span>}
                  </td>
                  <td><TierBadge tier={r.tier} /></td>
                  <td className="tnum text-right">{rupees(r.spend)}</td>
                  <td className="tnum px-5 text-right font-semibold">{rupees(r.need)} <span className="block text-xs font-normal text-ink-soft">for {TIER_LABEL[r.next]}</span></td>
                </tr>
              ))}
              {close.length === 0 && <tr><td colSpan={4} className="px-5 py-8 text-center text-ink-soft">No one is within {CLOSE_PCT}% of the next tier right now.</td></tr>}
            </tbody>
          </table>
        </section>

        <section className="card overflow-x-auto" aria-labelledby="top-h">
          <div className="px-5 pt-5">
            <h2 id="top-h" className="font-bold">Top customers</h2>
            <p className="text-xs text-ink-soft">By delivered spend in the last 12 months.</p>
          </div>
          <table className="mt-3 w-full min-w-[420px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
              <tr><th className="px-5 py-2">#</th><th>Customer</th><th>Tier</th><th className="px-5 text-right">12-month spend</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {top.map((r, i) => (
                <tr key={r.id} className="hover:bg-leaf-50">
                  <td className="tnum px-5 py-2.5 text-ink-soft">{i + 1}</td>
                  <td><Link href={`/admin/customers/${r.id}`} className="font-semibold text-leaf-700 hover:underline">{r.name ?? r.phone}</Link></td>
                  <td><TierBadge tier={r.tier} /></td>
                  <td className="tnum px-5 text-right font-semibold">{rupees(r.spend)}</td>
                </tr>
              ))}
              {top.length === 0 && <tr><td colSpan={4} className="px-5 py-8 text-center text-ink-soft">No delivered orders in the last 12 months.</td></tr>}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
