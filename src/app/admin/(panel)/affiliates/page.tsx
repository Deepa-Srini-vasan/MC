import Link from "next/link";
import { pageGuard } from "../guard";
import { rupees } from "@/lib/core/money";
import { canSend } from "@/lib/marketing/campaigns";
import { affiliateSummaries } from "@/lib/marketing/affiliates";
import { APPROVE_AFTER_DAYS } from "@/lib/marketing/affiliateRules";
import { syncAffiliatesNow } from "../../affiliateActions";
import { AffiliateForm, NEW_AFFILIATE } from "./AffiliateForm";
import { deleteAffiliate } from "../../deleteActions";
import { RowActions } from "../RowActions";
import { switchAffiliate } from "../../switchActions";

export const metadata = { title: "Affiliates" };

export default async function Affiliates() {
  const me = await pageGuard("customers");
  const editor = canSend(me.role);
  const list = await affiliateSummaries();
  const owed = list.reduce((s, a) => s + a.totals.earnedPaise, 0);

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Affiliates & influencers</h1>
          <p className="max-w-3xl text-sm text-ink-soft">
            Each partner gets a discount code for their followers and a commission on orders that use it. Commissions are earned {APPROVE_AFTER_DAYS} days after delivery if nothing was returned, and never on cancelled orders or the partner&apos;s own orders.
          </p>
        </div>
        {editor && <form action={syncAffiliatesNow}><button className="btn-ghost">Update commissions now</button></form>}
      </div>

      {owed > 0 && <p role="note" className="rounded-xl bg-grain-50 px-4 py-3 text-sm text-grain-700">You owe partners <b>{rupees(owed, { decimals: true })}</b> in earned commission. Open a partner to record a payout.</p>}

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Partners</caption>
          <thead className="bg-paper text-left text-xs uppercase tracking-wide text-ink-soft">
            <tr>
              <th scope="col" className="px-4 py-3">Partner</th><th scope="col" className="px-4">Code</th><th scope="col" className="px-4 text-right">Orders</th>
              <th scope="col" className="px-4 text-right">Sales</th><th scope="col" className="px-4 text-right">Pending</th><th scope="col" className="px-4 text-right">Earned, unpaid</th><th scope="col" className="px-4 text-right">Paid</th><th scope="col" className="row-actions px-4">Actions</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-ink-soft">No partners yet.{editor ? " Add the first one below." : ""}</td></tr>}
            {list.map((a) => (
              <tr key={a.id} className="border-t border-line">
                <td className="px-4 py-3">
                  <Link href={`/admin/affiliates/${a.id}`} className="font-bold hover:underline">{a.name}</Link>
                  {a.handle && <span className="ml-2 text-ink-soft">{a.handle}</span>}
                  {!a.isActive && <span className="pill ml-2 bg-line text-ink-soft">Off</span>}
                  <p className="text-xs text-ink-soft">{a.coupon.description} · {a.commissionPct}% commission</p>
                </td>
                <td className="px-4 font-mono font-bold">{a.coupon.code}</td>
                <td className="tnum px-4 text-right">{a.totals.orders}</td>
                <td className="tnum px-4 text-right">{rupees(a.totals.salesPaise)}</td>
                <td className="tnum px-4 text-right text-ink-soft">{rupees(a.totals.pendingPaise, { decimals: true })}</td>
                <td className={`tnum px-4 text-right ${a.totals.earnedPaise ? "font-bold" : ""}`}>{rupees(a.totals.earnedPaise, { decimals: true })}</td>
                <td className="tnum px-4 text-right">{rupees(a.totals.paidPaise, { decimals: true })}</td>
                <td className="row-actions px-4"><RowActions label={a.name} view={`/admin/affiliates/${a.id}`} toggle={editor ? { action: switchAffiliate, id: a.id, on: a.isActive, confirm: `Switch off ${a.name}? Their code ${a.coupon.code} stops working until switched on.` } : undefined} del={editor ? { action: deleteAffiliate, id: a.id, confirm: `Delete the partner “${a.name}”? Their code stops working. This can't be undone.` } : undefined} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editor && (
        <details className="card p-5" open={list.length === 0}>
          <summary className="cursor-pointer font-bold">Add a partner</summary>
          <div className="mt-4"><AffiliateForm initial={NEW_AFFILIATE} /></div>
        </details>
      )}
    </div>
  );
}
