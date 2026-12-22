import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { pageGuard } from "../../guard";
import { rupees } from "@/lib/core/money";
import { canSend } from "@/lib/marketing/campaigns";
import { partnerUrl, shareUrl } from "@/lib/marketing/affiliates";
import { COMMISSION_LABEL, commissionTotals, type CommissionStatus } from "@/lib/marketing/affiliateRules";
import { resetPartnerLink, voidCommission } from "../../../affiliateActions";
import { AffiliateForm } from "../AffiliateForm";
import { PayoutForm } from "./PayoutForm";
import { DeleteButton } from "../../DeleteButton";
import { deleteAffiliate } from "../../../deleteActions";

export const metadata = { title: "Affiliate" };

const STATUS_PILL: Record<CommissionStatus, string> = {
  PENDING: "bg-line text-ink-soft", APPROVED: "bg-grain-100 text-grain-700", PAID: "bg-leaf-100 text-leaf-800", VOID: "bg-red-50 text-red-800",
};
const day = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const r2 = (p: number) => rupees(p, { decimals: true });

export default async function AffiliatePage({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("customers");
  const editor = canSend(me.role);
  const { id } = await params;
  const a = await db.affiliate.findUnique({
    where: { id },
    include: { coupon: true, commissions: { orderBy: { orderDate: "desc" }, take: 300 }, payouts: { orderBy: { paidAt: "desc" } } },
  });
  if (!a) notFound();
  const t = commissionTotals(a.commissions);
  const c = a.coupon;

  return (
    <div className="grid gap-5">
      <div>
        <Link href="/admin/affiliates" className="text-sm text-ink-soft hover:underline">← Affiliates</Link>
        <h1 className="page-title">{a.name} {a.handle && <span className="text-lg font-normal text-ink-soft">{a.handle}</span>} {!a.isActive && <span className="pill ml-2 bg-line align-middle text-sm text-ink-soft">Off</span>}</h1>
        <p className="text-sm text-ink-soft">Code <b className="font-mono">{c.code}</b> · {c.description}{c.minOrderPaise ? ` on orders of ${rupees(c.minOrderPaise)}+` : ""} · {a.commissionPct}% commission · used {c.usedCount} time{c.usedCount === 1 ? "" : "s"}</p>
      </div>

      <dl className="grid gap-3 sm:grid-cols-5">
        {([["Orders", String(t.orders)], ["Sales", rupees(t.salesPaise)], ["Pending", r2(t.pendingPaise)], ["Earned, unpaid", r2(t.earnedPaise)], ["Paid", r2(t.paidPaise)]] as const).map(([l, v]) => (
          <div key={l} className="card p-4"><dt className="text-xs uppercase tracking-wide text-ink-soft">{l}</dt><dd className="tnum text-xl font-bold">{v}</dd></div>
        ))}
      </dl>

      <section className="card grid gap-3 p-5" aria-labelledby="links-h">
        <h2 id="links-h" className="font-bold">Links to send the partner</h2>
        <div className="grid gap-1">
          <p className="text-sm font-bold">Share link for their followers</p>
          <code className="break-all rounded-lg bg-paper px-3 py-2 text-sm">{shareUrl(c.code)}</code>
          <p className="text-xs text-ink-soft">Opens the store and fills in the code at checkout (customers can still remove it). They can also just tell people the code.</p>
        </div>
        <div className="grid gap-1">
          <p className="text-sm font-bold">Their private stats page</p>
          <code className="break-all rounded-lg bg-paper px-3 py-2 text-sm">{partnerUrl(a.statsToken)}</code>
          <p className="text-xs text-ink-soft">Shows their orders, sales and commission, with no customer details. Anyone with the link can see it, so send it only to them.</p>
          {editor && <form action={resetPartnerLink}><input type="hidden" name="id" value={a.id} /><button className="text-xs text-ink-soft underline">Make a new link (the old one stops working)</button></form>}
        </div>
      </section>

      {editor && t.earnedPaise > 0 && (
        <section className="card grid gap-3 p-5" aria-labelledby="pay-h">
          <h2 id="pay-h" className="font-bold">Pay {r2(t.earnedPaise)}</h2>
          {a.payoutDetails ? <p className="text-sm">Payout details: <b>{a.payoutDetails}</b></p> : <p className="text-sm text-ink-soft">No payout details saved. Add their UPI id or bank details below.</p>}
          <PayoutForm id={a.id} owedLabel={r2(t.earnedPaise)} />
        </section>
      )}

      <section className="card overflow-x-auto" aria-labelledby="orders-h">
        <h2 id="orders-h" className="px-5 pt-5 font-bold">Orders with this code</h2>
        <table className="mt-3 w-full text-sm">
          <thead className="bg-paper text-left text-xs uppercase tracking-wide text-ink-soft">
            <tr><th scope="col" className="px-4 py-2">Order</th><th scope="col" className="px-4">Date</th><th scope="col" className="px-4 text-right">Goods value</th><th scope="col" className="px-4 text-right">Commission</th><th scope="col" className="px-4">Status</th><th scope="col" className="px-4"><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {a.commissions.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-ink-soft">No orders with this code yet.</td></tr>}
            {a.commissions.map((x) => (
              <tr key={x.id} className="border-t border-line align-top">
                <td className="px-4 py-2"><Link href={`/admin/orders/${x.orderId}`} className="font-bold hover:underline">{x.orderNumber}</Link></td>
                <td className="px-4 py-2">{day(x.orderDate)}</td>
                <td className="tnum px-4 py-2 text-right">{rupees(x.basePaise)}</td>
                <td className="tnum px-4 py-2 text-right">{x.status === "VOID" ? "—" : `${r2(x.amountPaise)} (${x.pct}%)`}</td>
                <td className="px-4 py-2">
                  <span className={`pill ${STATUS_PILL[x.status as CommissionStatus] ?? ""}`}>{COMMISSION_LABEL[x.status as CommissionStatus] ?? x.status}</span>
                  {x.voidReason && <p className="text-xs text-ink-soft">{x.voidReason}</p>}
                </td>
                <td className="px-4 py-2 text-right">
                  {editor && (x.status === "PENDING" || x.status === "APPROVED") && (
                    <details>
                      <summary className="cursor-pointer text-xs text-red-700 underline">Don&apos;t count</summary>
                      <form action={voidCommission} className="mt-2 grid gap-2">
                        <input type="hidden" name="id" value={x.id} />
                        <label htmlFor={`vr-${x.id}`} className="sr-only">Reason</label>
                        <input id={`vr-${x.id}`} name="reason" placeholder="Reason" maxLength={120} className="input text-xs" />
                        <button className="rounded-full bg-red-700 px-3 py-1 text-xs font-bold text-white">Don&apos;t count this order</button>
                      </form>
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {a.payouts.length > 0 && (
        <section className="card grid gap-2 p-5" aria-labelledby="payouts-h">
          <h2 id="payouts-h" className="font-bold">Payouts</h2>
          <ul className="divide-y divide-line text-sm">
            {a.payouts.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{day(p.paidAt)} · ref {p.reference ?? "—"}{p.note ? ` · ${p.note}` : ""}</span><b className="tnum">{r2(p.amountPaise)}</b></li>)}
          </ul>
        </section>
      )}

      <section className="card p-5" aria-labelledby="edit-h">
        <h2 id="edit-h" className="mb-4 font-bold">Partner details</h2>
        <AffiliateForm
          readOnly={!editor}
          initial={{
            id: a.id, name: a.name, handle: a.handle ?? "", phone: a.phone ?? "", email: a.email ?? "", code: c.code, commissionPct: a.commissionPct,
            discountType: c.type === "FLAT" ? "FLAT" : "PERCENT", discountValue: c.type === "FLAT" ? c.value / 100 : c.value, minOrder: c.minOrderPaise / 100,
            maxDiscount: c.maxDiscountPaise ? String(c.maxDiscountPaise / 100) : "", payoutDetails: a.payoutDetails ?? "", notes: a.notes ?? "", isActive: a.isActive,
          }}
        />
        {editor && (
          <div className="mt-5 border-t border-line pt-4">
            <DeleteButton action={deleteAffiliate} id={a.id} label="Delete partner" confirm={`Delete the partner ${a.name}? Their code ${c.code} is removed too if no order used it. This can't be undone.`} hint="Only a partner with no commissions and no payouts can be deleted. Otherwise switch them off." />
          </div>
        )}
      </section>
    </div>
  );
}
