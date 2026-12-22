import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { QUOTE_STATUS, TIERS, tierUnitPrice, isTier } from "@/lib/b2b/b2b";
import { getSettings } from "@/lib/core/settings";
import { sendQuote } from "../../../../actions";
import { pageGuard } from "../../../guard";
import { canDecideB2B } from "@/lib/orders/refundLimits";

export default async function AdminQuoteDetail({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("b2b");
  const { id } = await params;
  const now = new Date();
  const [q, settings] = await Promise.all([
    db.quote.findUnique({
      where: { id },
      include: {
        business: true, order: true,
        items: { include: { variant: { include: { product: true, tierPrices: true, batches: { where: { expiryDate: { gt: now } }, select: { qtyOnHand: true } } } } } },
      },
    }),
    getSettings(),
  ]);
  if (!q) notFound();
  const tier = isTier(q.business.tier) ? q.business.tier : "RETAILER";
  const editable = ["REQUESTED", "SENT"].includes(q.status);
  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <Link href="/admin/b2b/quotes" className="text-sm text-ink-soft hover:underline">← Quotes</Link>
        <h1 className="page-title">Quote {q.number}</h1>
        {(q.status === "SENT" || q.status === "ACCEPTED") && <a href={`/proforma/${q.number}/pdf`} className="btn-ghost px-3 py-1.5 text-sm" download>Download quote PDF</a>}
        <p className="text-sm text-ink-soft">
          <Link href={`/admin/b2b/${q.business.id}`} className="text-leaf-700 underline">{q.business.businessName}</Link> · {TIERS[tier].label} · {q.business.city}, {q.business.state} · {QUOTE_STATUS[q.status]}
          {q.order && <> · <Link href={`/admin/orders/${q.order.id}`} className="text-leaf-700 underline">order {q.order.number}</Link></>}
        </p>
      </div>
      {q.buyerNote && <p className="card p-4 text-sm"><b>Buyer’s note:</b> {q.buyerNote}</p>}
      <form action={sendQuote} className="grid gap-4">
        <input type="hidden" name="id" value={q.id} />
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase text-ink-soft"><tr><th className="px-4 py-3">Product</th><th className="text-right">Stock</th><th className="text-right">Tier price</th><th className="text-right">Retail</th><th>Units</th><th>Quoted ₹ / unit</th></tr></thead>
            <tbody className="divide-y divide-line">
              {q.items.map((i) => {
                const stock = i.variant.batches.reduce((s, b) => s + b.qtyOnHand, 0);
                const tp = tierUnitPrice(i.variant, tier, settings);
                return (
                  <tr key={i.id}>
                    <td className="px-4 py-2.5">{i.variant.product.name}<span className="block text-xs text-ink-faint">{i.variant.label} · {i.variant.sku} · case {i.variant.casePack}</span></td>
                    <td className={`tnum text-right ${stock < i.qty ? "font-semibold text-red-700" : ""}`}>{stock}</td>
                    <td className="tnum text-right">{rupees(tp, { decimals: true })}</td>
                    <td className="tnum text-right">{rupees(i.variant.pricePaise)}</td>
                    <td><input name={`qty_${i.id}`} type="number" min={1} defaultValue={i.qty} disabled={!editable} aria-label="Units" className="input tnum w-24 py-1.5" /></td>
                    <td><input name={`price_${i.id}`} type="number" step="0.01" min={0.01} defaultValue={((i.unitPaise ?? tp) / 100).toFixed(2)} disabled={!editable} aria-label="Quoted price per unit" className="input tnum w-28 py-1.5" required /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="card grid gap-3 p-5 sm:grid-cols-3">
          <div><label className="label" htmlFor="qf">Freight ₹ (incl. GST)</label><input id="qf" name="freight" type="number" step="0.01" min={0} defaultValue={q.freightPaise / 100} disabled={!editable} className="input tnum" /></div>
          <div><label className="label" htmlFor="qv">Valid for (days)</label><input id="qv" name="validDays" type="number" min={1} max={60} defaultValue={7} disabled={!editable} className="input tnum" /></div>
          <div className="sm:col-span-3"><label className="label" htmlFor="qs">Note to buyer</label><textarea id="qs" name="salesNote" defaultValue={q.salesNote ?? ""} disabled={!editable} className="input min-h-16" placeholder="Delivery schedule, payment terms, anything else" /></div>
          {editable && canDecideB2B(me.role) && <button className="btn-primary justify-self-start">{q.status === "SENT" ? "Update and resend quote" : "Send quote to buyer"}</button>}
          {editable && !canDecideB2B(me.role) && <p className="text-sm text-ink-soft sm:col-span-3">Quotes are priced and sent by sales or a manager.</p>}
          {!editable && <p className="text-sm text-ink-soft sm:col-span-3">This quote is {QUOTE_STATUS[q.status].toLowerCase()} and can no longer be changed.</p>}
        </div>
      </form>
    </div>
  );
}
