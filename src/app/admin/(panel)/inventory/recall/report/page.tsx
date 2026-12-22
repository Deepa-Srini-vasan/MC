import Link from "next/link";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { PrintButton } from "@/app/admin/print/PrintButton";
import { pageGuard } from "../../../guard";
import { recallImpact } from "../recallCore";

export const metadata = { title: "Recall report" };

const date = (d: Date | null) => (d ? d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "—");

/** Printable list of everyone who received a recalled batch, for FSSAI recall records. */
export default async function RecallReport({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  const me = await pageGuard("inventory");
  const { batch: batchId } = await searchParams;
  const impact = batchId ? await recallImpact(batchId) : null;
  if (!impact) return <p className="card p-5 text-sm">Batch not found. <Link href="/admin/inventory/recall" className="underline">Back to recall</Link></p>;
  const b = impact.batch;
  const groups = [
    { title: "Customers who received the batch", orders: impact.received },
    { title: "Orders not yet shipped at the time of this report", orders: impact.notShipped },
    { title: "Other orders (cancelled / closed)", orders: impact.other },
  ].filter((g) => g.orders.length);
  const units = (list: typeof impact.received) => list.reduce((s, o) => s + o.qty, 0);

  return (
    <div className="recall-report grid gap-5 bg-white text-ink">
      {/* Hide the admin chrome when printing so only the report is on paper. */}
      <style>{`@media print { aside, [data-tour], .no-print { display: none !important; } main { padding: 0 !important; } body, .min-h-screen { background: #fff !important; } .recall-report table { font-size: 11px; } }`}</style>
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Link href={`/admin/inventory/recall?batch=${b.id}`} className="text-sm text-leaf-700 underline">← Recall</Link>
        <div className="flex gap-2">
          <a href={`/api/admin/inventory/export?recall=${b.id}`} className="btn-ghost">Download CSV</a>
          <PrintButton auto={false} label="Print report" />
        </div>
      </div>

      <header className="grid gap-1 border-b border-line pb-3">
        <h1 className="text-xl font-bold">Product recall report — Nutri Foodzee</h1>
        <p className="text-sm">
          <b>{b.variant.product.name}</b> · {b.variant.label} · SKU <span className="font-mono">{b.variant.sku}</span> · Batch <span className="font-mono font-bold">{b.batchNo}</span>
        </p>
        <p className="text-sm">Mfg {date(b.mfgDate)} · Expiry {date(b.expiryDate)} · Received {b.qtyReceived} units</p>
        <p className="text-sm">
          Status: {b.recalledAt ? <>Recalled on {date(b.recalledAt)} — {b.recallReason}</> : <b>Not recalled (impact preview)</b>}
        </p>
        <p className="text-xs text-ink-soft">
          Prepared {new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} by {me.name ?? me.phone}.
          Distributed: {units(impact.received)} units to {impact.received.length} orders · Unshipped holding batch: {units(impact.notShipped)} units · Quarantined on hand: {b.qtyOnHand}.
        </p>
      </header>

      {groups.length === 0 && <p className="text-sm">No orders received units from this batch.</p>}
      {groups.map((g) => (
        <section key={g.title} className="grid gap-2">
          <h2 className="font-bold">{g.title} ({g.orders.length} orders, {units(g.orders)} units)</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead className="text-left text-xs uppercase">
                <tr className="border-b border-ink">
                  <th scope="col" className="py-1 pr-2">#</th><th scope="col" className="pr-2">Order</th><th scope="col" className="pr-2">Date</th><th scope="col" className="pr-2">Customer</th>
                  <th scope="col" className="pr-2">Phone</th><th scope="col" className="pr-2">City</th><th scope="col" className="pr-2 text-right">Units</th><th scope="col" className="pr-2">Status</th>
                  <th scope="col" className="pr-2">Shipped</th><th scope="col" className="pr-2">Delivered</th><th scope="col">AWB</th>
                </tr>
              </thead>
              <tbody>
                {g.orders.map((o, i) => (
                  <tr key={o.orderId} className="border-b border-line">
                    <td className="py-1 pr-2 tnum">{i + 1}</td><td className="pr-2 font-mono">{o.number}</td><td className="pr-2">{date(o.orderedAt)}</td>
                    <td className="pr-2">{o.name}</td><td className="pr-2 tnum">{o.phone}</td><td className="pr-2">{o.city}</td><td className="pr-2 tnum text-right">{o.qty}</td>
                    <td className="pr-2">{ORDER_STATUS_LABEL[o.status] ?? o.status}</td><td className="pr-2">{date(o.shippedAt)}</td><td className="pr-2">{date(o.deliveredAt)}</td><td className="font-mono text-xs">{o.awb ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      <footer className="mt-6 grid gap-6 text-sm sm:grid-cols-2">
        <p>Units recovered from customers: ____________</p>
        <p>Signature (FBO / authorised person): ____________</p>
      </footer>
    </div>
  );
}
