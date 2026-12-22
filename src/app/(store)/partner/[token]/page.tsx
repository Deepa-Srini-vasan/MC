import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { partnerView, shareUrl } from "@/lib/marketing/affiliates";
import { APPROVE_AFTER_DAYS, COMMISSION_LABEL, type CommissionStatus } from "@/lib/marketing/affiliateRules";
import { rupees } from "@/lib/core/money";

/**
 * A partner's private stats page (/partner/<token>; the token is in Admin → Affiliates). Shows only their
 * own numbers: no customer names, phones, addresses or order numbers. English only (sent to partners by staff).
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Partner stats", robots: { index: false, follow: false }, referrer: "no-referrer" };

const r2 = (p: number) => rupees(p, { decimals: true });
const day = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const month = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "short", year: "numeric" });

export default async function PartnerPage({ params }: { params: Promise<{ token: string }> }) {
  const v = await partnerView((await params).token);
  if (!v) notFound();
  const { affiliate: a, totals: t, rows, payouts } = v;

  const months = new Map<string, { label: string; orders: number; sales: number; commission: number }>();
  for (const r of rows) {
    if (r.status === "VOID") continue;
    const k = month(r.orderDate);
    const m = months.get(k) ?? { label: k, orders: 0, sales: 0, commission: 0 };
    m.orders++; m.sales += r.basePaise; m.commission += r.amountPaise;
    months.set(k, m);
  }

  return (
    <div className="wrap grid gap-6 py-10">
      <header className="storybook-card grid gap-2 px-6 py-8 text-center">
        <p className="text-xs font-bold uppercase tracking-[.22em] text-grain-700">Nutri Foodzee partner</p>
        <h1 className="text-3xl sm:text-4xl">Hi {a.name.split(" ")[0]}!</h1>
        <p className="text-ink-soft">Your code <b className="font-mono text-ink">{a.coupon.code}</b> gives your followers {a.coupon.description.replace(/ with .*$/, "")}. You earn {a.commissionPct}% on their orders.</p>
        {!a.isActive && <p className="font-bold text-red-700">Your code is paused. Please contact us.</p>}
        <p className="mx-auto mt-2 max-w-full break-all rounded-xl bg-paper px-3 py-2 text-sm">Share link: <b>{shareUrl(a.coupon.code)}</b></p>
      </header>

      <dl className="grid gap-3 sm:grid-cols-5">
        {([["Orders", String(t.orders)], ["Sales", rupees(t.salesPaise)], ["Pending", r2(t.pendingPaise)], ["Earned, to be paid", r2(t.earnedPaise)], ["Paid to you", r2(t.paidPaise)]] as const).map(([l, val]) => (
          <div key={l} className="card p-4 text-center"><dt className="text-xs uppercase tracking-wide text-ink-soft">{l}</dt><dd className="tnum text-xl font-bold">{val}</dd></div>
        ))}
      </dl>
      <p className="text-sm text-ink-soft">Commission is on the order value after discounts, without delivery charges. It becomes “earned” {APPROVE_AFTER_DAYS} days after the order is delivered, if nothing was returned. Cancelled orders and your own orders don&apos;t count.</p>

      {months.size > 0 && (
        <section className="card overflow-x-auto" aria-labelledby="pm-h">
          <h2 id="pm-h" className="px-5 pt-5 text-xl">By month</h2>
          <table className="mt-3 w-full text-sm">
            <thead className="bg-paper text-left text-xs uppercase tracking-wide text-ink-soft"><tr><th scope="col" className="px-4 py-2">Month</th><th scope="col" className="px-4 text-right">Orders</th><th scope="col" className="px-4 text-right">Sales</th><th scope="col" className="px-4 text-right">Commission</th></tr></thead>
            <tbody>{[...months.values()].map((m) => <tr key={m.label} className="border-t border-line"><td className="px-4 py-2">{m.label}</td><td className="tnum px-4 text-right">{m.orders}</td><td className="tnum px-4 text-right">{rupees(m.sales)}</td><td className="tnum px-4 text-right">{r2(m.commission)}</td></tr>)}</tbody>
          </table>
        </section>
      )}

      <section className="card overflow-x-auto" aria-labelledby="po-h">
        <h2 id="po-h" className="px-5 pt-5 text-xl">Orders with your code</h2>
        <table className="mt-3 w-full text-sm">
          <thead className="bg-paper text-left text-xs uppercase tracking-wide text-ink-soft"><tr><th scope="col" className="px-4 py-2">Date</th><th scope="col" className="px-4 text-right">Order value</th><th scope="col" className="px-4 text-right">Your commission</th><th scope="col" className="px-4">Status</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-ink-soft">No orders yet. Share your code to get started!</td></tr>}
            {rows.slice(0, 100).map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="px-4 py-2">{day(r.orderDate)}</td>
                <td className="tnum px-4 text-right">{rupees(r.basePaise)}</td>
                <td className="tnum px-4 text-right">{r.status === "VOID" ? "—" : r2(r.amountPaise)}</td>
                <td className="px-4">{COMMISSION_LABEL[r.status as CommissionStatus] ?? r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {payouts.length > 0 && (
        <section className="card grid gap-2 p-5" aria-labelledby="pp-h">
          <h2 id="pp-h" className="text-xl">Payments to you</h2>
          <ul className="divide-y divide-line text-sm">{payouts.map((p) => <li key={p.id} className="flex justify-between py-2"><span>{day(p.paidAt)}</span><b className="tnum">{r2(p.amountPaise)}</b></li>)}</ul>
        </section>
      )}
    </div>
  );
}
