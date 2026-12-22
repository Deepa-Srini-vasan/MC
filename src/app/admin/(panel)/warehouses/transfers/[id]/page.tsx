import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { isTransferStatus, TRANSFER_STATUS } from "@/lib/inventory/warehouseRules";
import { cancelTransfer, dispatchTransfer, receiveTransfer } from "../../../../warehouseActions";
import { pageGuard } from "../../../guard";
import { ActionForm } from "../../../suppliers/ActionForm";

export const metadata = { title: "Stock transfer" };

const when = (d: Date | null, by: string | null) =>
  d ? `${d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}${by ? ` by ${by}` : ""}` : "—";

export default async function TransferPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  await pageGuard("inventory");
  const { id } = await params;
  const { created } = await searchParams;
  const t = await db.stockTransfer.findUnique({
    where: { id },
    include: {
      from: true, to: true,
      items: { include: { batch: { select: { id: true, batchNo: true, expiryDate: true, qtyOnHand: true, recalledAt: true, variant: { select: { label: true, sku: true, product: { select: { name: true } } } } } } } },
    },
  });
  if (!t) notFound();
  const st = isTransferStatus(t.status) ? TRANSFER_STATUS[t.status] : { label: t.status, cls: "bg-line" };
  const sent = t.items.reduce((s, i) => s + i.qty, 0);
  const receiving = t.status === "IN_TRANSIT";

  const table = (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <caption className="sr-only">Batches on {t.number}</caption>
        <thead className="text-left text-xs uppercase text-ink-soft">
          <tr>
            <th scope="col" className="py-2">Product</th><th scope="col">Batch</th><th scope="col">Expiry</th><th scope="col" className="text-right">Sent</th>
            {(receiving || t.status === "RECEIVED") && <th scope="col" className="text-right">Arrived</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {t.items.map((i) => (
            <tr key={i.id}>
              <td className="py-2">{i.batch.variant.product.name} <span className="text-ink-soft">· {i.batch.variant.label} · <span className="font-mono text-xs">{i.batch.variant.sku}</span></span></td>
              <td className="py-2"><Link href={`/admin/inventory/${i.batch.id}`} className="font-mono text-leaf-700 underline">{i.batch.batchNo}</Link>{i.batch.recalledAt && <span className="pill ml-1 bg-red-100 text-red-800">Recalled</span>}</td>
              <td className="py-2">{i.batch.expiryDate.toLocaleDateString("en-IN")}</td>
              <td className="tnum py-2 text-right">{i.qty}</td>
              {receiving && (
                <td className="py-2 text-right">
                  <label className="sr-only" htmlFor={`g-${i.id}`}>Units of batch {i.batch.batchNo} that arrived</label>
                  <input id={`g-${i.id}`} name={`got_${i.id}`} type="number" min={0} max={i.qty} placeholder={String(i.qty)} className="input tnum ml-auto w-24 py-1" />
                </td>
              )}
              {t.status === "RECEIVED" && (
                <td className={`tnum py-2 text-right ${i.qtyReceived !== i.qty ? "font-semibold text-red-700" : ""}`}>
                  {i.receivedBatchId ? <Link href={`/admin/inventory/${i.receivedBatchId}`} className="underline">{i.qtyReceived}</Link> : i.qtyReceived}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/warehouses/transfers" className="text-sm text-leaf-700 underline">← Stock transfers</Link>
          <h1 className="flex flex-wrap items-center gap-2 page-title">{t.number} <span className={`pill text-sm ${st.cls}`}>{st.label}</span></h1>
          <p className="text-sm text-ink-soft"><span className="font-mono">{t.from.code}</span> {t.from.name} → <span className="font-mono">{t.to.code}</span> {t.to.name} · {sent} units in {t.items.length} batch{t.items.length === 1 ? "" : "es"}</p>
        </div>
        {(t.status === "DRAFT" || t.status === "IN_TRANSIT") && (
          <ActionForm action={cancelTransfer} submitLabel="Cancel transfer" buttonClass="btn-ghost text-red-700" className="max-w-xs"
            confirmText={t.status === "IN_TRANSIT" ? `Cancel ${t.number}? Its ${sent} units go back into ${t.from.code}.` : `Cancel ${t.number}?`}>
            <input type="hidden" name="id" value={t.id} />
          </ActionForm>
        )}
      </div>
      {created && <p role="status" className="text-sm text-leaf-700">Transfer saved as a draft. Dispatch it when the goods leave {t.from.code}.</p>}

      <dl className="card grid gap-2 p-5 text-sm sm:grid-cols-3">
        <div><dt className="text-ink-soft">Created</dt><dd>{when(t.createdAt, t.createdBy)}</dd></div>
        <div><dt className="text-ink-soft">Dispatched</dt><dd>{when(t.dispatchedAt, t.dispatchedBy)}</dd></div>
        <div><dt className="text-ink-soft">Received</dt><dd>{when(t.receivedAt, t.receivedBy)}</dd></div>
        {t.note && <div className="sm:col-span-3"><dt className="text-ink-soft">Note</dt><dd>{t.note}</dd></div>}
      </dl>

      {t.status === "DRAFT" ? (
        <section className="card grid gap-4 p-5" aria-labelledby="items-h">
          <h2 id="items-h" className="font-bold">Batches to send</h2>
          {table}
          <ActionForm action={dispatchTransfer} submitLabel="Dispatch now" pendingLabel="Dispatching…" className="flex flex-wrap items-center gap-3"
            confirmText={`Dispatch ${t.number}? ${sent} units leave ${t.from.code} and are off sale until ${t.to.code} receives them.`}>
            <input type="hidden" name="id" value={t.id} />
          </ActionForm>
        </section>
      ) : receiving ? (
        <section aria-labelledby="items-h">
          <ActionForm action={receiveTransfer} submitLabel={`Receive into ${t.to.code}`} pendingLabel="Receiving…" className="card grid gap-4 p-5">
            <input type="hidden" name="id" value={t.id} />
            <h2 id="items-h" className="font-bold">Receive</h2>
            <p className="text-sm text-ink-soft">Count what arrived. Leave a box empty if everything on that line arrived; enter fewer if some is missing or damaged.</p>
            {table}
          </ActionForm>
        </section>
      ) : (
        <section className="card grid gap-4 p-5" aria-labelledby="items-h">
          <h2 id="items-h" className="font-bold">Batches</h2>
          {table}
        </section>
      )}
    </div>
  );
}
