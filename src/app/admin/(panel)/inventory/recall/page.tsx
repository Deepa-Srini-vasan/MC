import Link from "next/link";
import { db, ci } from "@/lib/core/db";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { pageGuard } from "../../guard";
import { InvForm } from "../InvForm";
import { recallBatch, sendRecallNotice, liftRecall } from "../../../inventoryActions";
import { DEFAULT_RECALL_MESSAGE, recallImpact, type AffectedOrder } from "./recallCore";

export const metadata = { title: "Batch recall" };

const date = (d: Date | null) => (d ? d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "—");
const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || "";

export default async function Recall({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("inventory");
  const sp = await searchParams;
  const q = pick(sp.q).slice(0, 60);
  const batchId = pick(sp.batch);

  const results = q && !batchId
    ? await db.batch.findMany({
        where: { OR: [{ batchNo: ci(q) }, { variant: { product: { name: ci(q) } } }, { variant: { sku: { contains: q.toUpperCase() } } }] },
        include: { variant: { include: { product: { select: { name: true } } } }, _count: { select: { allocations: true } } },
        orderBy: { createdAt: "desc" },
        take: 30,
      })
    : [];
  const impact = batchId ? await recallImpact(batchId) : null;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <Link href="/admin/inventory" className="text-sm text-leaf-700 underline">← Inventory</Link>
        <h1 className="page-title">Batch recall</h1>
        <p className="text-sm text-ink-soft">Find a batch, check who received it, then stop it being sold and tell customers. Keep the recall report for your FSSAI records.</p>
      </div>

      <section className="card grid gap-3 p-5" aria-labelledby="find-h">
        <h2 id="find-h" className="font-bold">Find a batch</h2>
        <form className="flex max-w-xl flex-wrap gap-2" role="search">
          <label htmlFor="rq" className="sr-only">Batch number, SKU or product name</label>
          <input id="rq" name="q" defaultValue={q} className="input min-w-0 flex-1" placeholder="Batch number (e.g. B2609A), SKU or product name" />
          <button className="btn-ghost">Search</button>
        </form>
        {q && !batchId && (results.length === 0 ? <p className="text-sm text-ink-soft">No batches match “{q}”.</p> : (
          <ul className="divide-y divide-line text-sm">
            {results.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={`/admin/inventory/recall?batch=${b.id}`} className="text-leaf-700 underline">
                  <span className="font-mono font-semibold">{b.batchNo}</span> · {b.variant.product.name} · {b.variant.label}
                </Link>
                <span className="flex items-center gap-2 text-ink-soft">
                  <span className="tnum">{b.qtyOnHand} on hand · {b._count.allocations} order line{b._count.allocations === 1 ? "" : "s"} · exp {date(b.expiryDate)}</span>
                  {b.recalledAt && <span className="pill bg-red-100 text-red-800">Recalled</span>}
                </span>
              </li>
            ))}
          </ul>
        ))}
      </section>

      {batchId && !impact && <p className="card p-5 text-sm text-red-700">That batch doesn&apos;t exist. Search again.</p>}

      {impact && (() => {
        const b = impact.batch;
        const nsUnits = impact.notShipped.reduce((s, o) => s + o.qty, 0);
        const rcUnits = impact.received.reduce((s, o) => s + o.qty, 0);
        const shortfall = nsUnits > impact.replacementStock;
        const onHand = impact.copies.reduce((s, c) => s + c.qtyOnHand, 0);
        return (
          <>
            <section className="card grid gap-4 p-5" aria-labelledby="impact-h">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 id="impact-h" className="text-lg font-bold">
                    <span className="font-mono">{b.batchNo}</span> · {b.variant.product.name} · {b.variant.label}{" "}
                    {b.recalledAt && <span className="pill bg-red-100 align-middle text-red-800">Recalled {date(b.recalledAt)}</span>}
                  </h2>
                  <p className="text-sm text-ink-soft">SKU <span className="font-mono">{b.variant.sku}</span> · Mfg {date(b.mfgDate)} · Expiry {date(b.expiryDate)} · {b.qtyReceived} received</p>
                  {impact.copies.length > 1 && (
                    <p className="mt-1 text-sm">
                      In {impact.copies.length} warehouses: {impact.copies.map((c) => `${c.warehouse.code} ${c.qtyOnHand}${c.recalledAt ? " (recalled)" : ""}`).join(" · ")}. A recall covers every warehouse.
                    </p>
                  )}
                  {b.recallReason && <p className="mt-1 text-sm"><b>Reason:</b> {b.recallReason}</p>}
                </div>
                <Link href={`/admin/inventory/${b.id}`} className="btn-ghost">Batch history</Link>
              </div>
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  [b.recalledAt ? "On hand (quarantined)" : "On hand to quarantine", onHand],
                  ["Unshipped orders", `${impact.notShipped.length} (${nsUnits} units)`],
                  ["Shipped / delivered orders", `${impact.received.length} (${rcUnits} units)`],
                  ["Replacement stock in other batches", impact.replacementStock],
                ].map(([k, v]) => (
                  <div key={String(k)} className="rounded-lg border border-line p-3"><dt className="text-xs font-semibold uppercase text-ink-soft">{k}</dt><dd className="tnum text-xl font-bold">{v}</dd></div>
                ))}
              </dl>
            </section>

            <OrderTable
              title="Not yet shipped"
              hint={b.recalledAt
                ? "Orders still holding units from this batch had no replacement stock when it was recalled. Hold or cancel them."
                : shortfall
                  ? `Only ${impact.replacementStock} good units are available, so some of these orders will be flagged “no replacement stock” instead of moved.`
                  : "These orders will be moved to other good batches (earliest expiry first). Packed orders must be repacked."}
              orders={impact.notShipped}
              shippedCols={false}
            />
            <OrderTable title="Already shipped or delivered" hint="These customers have the product. Send them the notice below and record returns." orders={impact.received} shippedCols />
            {impact.other.length > 0 && <OrderTable title="Other orders" hint="Cancelled or closed orders that still reference this batch." orders={impact.other} shippedCols />}

            {!b.recalledAt ? (
              <section className="card grid gap-3 border-l-4 border-l-red-600 p-5" aria-labelledby="confirm-h">
                <h2 id="confirm-h" className="font-bold">Recall this batch</h2>
                <InvForm action={recallBatch} submitLabel="Recall batch" pendingLabel="Recalling…" buttonClass="btn-primary w-max bg-red-700 hover:bg-red-800" className="grid gap-3">
                  <input type="hidden" name="batchId" value={b.id} />
                  <div>
                    <label className="label" htmlFor="reason">Reason for recall</label>
                    <textarea id="reason" name="reason" required minLength={5} maxLength={500} rows={2} className="input" placeholder="e.g. Lab test found aflatoxin above limit (report LR-2412)" />
                  </div>
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="notify" defaultChecked={impact.received.length > 0} className="mt-1" />
                    <span>Send a WhatsApp notice to the {impact.received.length} customer order{impact.received.length === 1 ? "" : "s"} that received this batch</span>
                  </label>
                  <div>
                    <label className="label" htmlFor="message">Customer message</label>
                    <textarea id="message" name="message" rows={4} maxLength={1000} defaultValue={DEFAULT_RECALL_MESSAGE} className="input" aria-describedby="message-help" />
                    <p id="message-help" className="mt-1 text-xs text-ink-soft">Placeholders: {"{name} {product} {pack} {batch} {order}"}</p>
                  </div>
                  <label className="flex items-start gap-2 text-sm font-semibold">
                    <input type="checkbox" name="confirm" required className="mt-1" />
                    <span>I understand this stops batch {b.batchNo} being sold, quarantines {onHand} units on hand{impact.copies.length > 1 ? ` across ${impact.copies.length} warehouses` : ""} and moves {impact.notShipped.length} unshipped order{impact.notShipped.length === 1 ? "" : "s"} to other batches.</span>
                  </label>
                </InvForm>
              </section>
            ) : (
              <>
                <section className="card flex flex-wrap items-center justify-between gap-3 p-5" aria-labelledby="report-h">
                  <div>
                    <h2 id="report-h" className="font-bold">Recall report</h2>
                    <p className="text-sm text-ink-soft">List of affected customers and orders for FSSAI records.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/admin/inventory/recall/report?batch=${b.id}`} className="btn-ghost">Printable report</Link>
                    <a href={`/api/admin/inventory/export?recall=${b.id}`} className="btn-ghost">Download CSV</a>
                  </div>
                </section>
                <section className="card grid gap-3 p-5" aria-labelledby="notice-h">
                  <h2 id="notice-h" className="font-bold">Message customers again</h2>
                  <InvForm action={sendRecallNotice} submitLabel="Send WhatsApp notice" pendingLabel="Sending…" buttonClass="btn-ghost w-max" className="grid gap-3">
                    <input type="hidden" name="batchId" value={b.id} />
                    <label className="sr-only" htmlFor="message2">Customer message</label>
                    <textarea id="message2" name="message" rows={4} maxLength={1000} defaultValue={DEFAULT_RECALL_MESSAGE} className="input" />
                  </InvForm>
                </section>
                {me.role === "ADMIN" && (
                  <section className="card grid gap-3 p-5" aria-labelledby="lift-h">
                    <h2 id="lift-h" className="font-bold">Lift recall</h2>
                    <p className="text-sm text-ink-soft">Only if the batch has been cleared. Stock is not put back automatically — count the batch and update it on the inventory page.</p>
                    <InvForm action={liftRecall} submitLabel="Lift recall" pendingLabel="Lifting…" buttonClass="btn-ghost w-max" className="grid gap-3">
                      <input type="hidden" name="batchId" value={b.id} />
                      <label className="label" htmlFor="lift-note">Note</label>
                      <textarea id="lift-note" name="note" required minLength={5} maxLength={300} rows={2} className="input" placeholder="e.g. Retest passed, lab report LR-2419" />
                    </InvForm>
                  </section>
                )}
              </>
            )}
          </>
        );
      })()}
    </div>
  );
}

function OrderTable({ title, hint, orders, shippedCols }: { title: string; hint: string; orders: AffectedOrder[]; shippedCols: boolean }) {
  return (
    <section className="card overflow-hidden" aria-label={title}>
      <div className="border-b border-line px-5 py-3">
        <h2 className="font-bold">{title} <span className="font-normal text-ink-soft">({orders.length})</span></h2>
        {orders.length > 0 && <p className="text-sm text-ink-soft">{hint}</p>}
      </div>
      {orders.length === 0 ? <p className="p-5 text-sm text-ink-soft">None.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="text-left text-xs uppercase text-ink-soft">
              <tr>
                <th scope="col" className="px-5 py-2">Order</th><th scope="col">Status</th><th scope="col">Customer</th><th scope="col">Phone</th><th scope="col" className="text-right">Units</th>
                {shippedCols ? <><th scope="col" className="pl-5">Shipped</th><th scope="col" className="px-5">Delivered</th></> : <th scope="col" className="px-5">Ordered</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {orders.map((o) => (
                <tr key={o.orderId}>
                  <td className="px-5 py-2"><Link href={`/admin/orders/${o.orderId}`} className="font-semibold text-leaf-700 underline">{o.number}</Link></td>
                  <td>{ORDER_STATUS_LABEL[o.status] ?? o.status}</td>
                  <td>{o.name}<span className="block text-xs text-ink-soft">{o.city}</span></td>
                  <td className="tnum"><a href={`tel:${o.phone}`} className="underline">{o.phone}</a></td>
                  <td className="tnum text-right">{o.qty}</td>
                  {shippedCols ? <><td className="pl-5">{date(o.shippedAt)}</td><td className="px-5">{date(o.deliveredAt)}</td></> : <td className="px-5">{date(o.orderedAt)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
