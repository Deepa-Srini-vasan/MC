import Link from "next/link";
import { db } from "@/lib/core/db";
import { listWarehouses } from "@/lib/inventory/warehouses";
import { createTransfer } from "../../../../warehouseActions";
import { pageGuard } from "../../../guard";
import { ActionForm } from "../../../suppliers/ActionForm";

export const metadata = { title: "New stock transfer" };

export default async function NewTransfer({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await pageGuard("inventory");
  const sp = await searchParams;
  const all = await listWarehouses();
  const active = all.filter((w) => w.isActive);
  const from = all.find((w) => w.id === sp.from) ?? null;
  const to = active.find((w) => w.id === sp.to && w.id !== from?.id) ?? null;
  const now = new Date();
  const batches = from
    ? await db.batch.findMany({
        where: { warehouseId: from.id, qtyOnHand: { gt: 0 }, recalledAt: null, expiryDate: { gt: now } },
        orderBy: [{ variant: { product: { name: "asc" } } }, { variant: { sortOrder: "asc" } }, { expiryDate: "asc" }],
        include: { variant: { select: { label: true, sku: true, product: { select: { name: true } } } } },
      })
    : [];

  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <Link href="/admin/warehouses/transfers" className="text-sm text-leaf-700 underline">← Stock transfers</Link>
        <h1 className="page-title">New stock transfer</h1>
        <p className="mt-1 text-sm text-ink-soft">Pick the warehouses, then how many units of each batch to send. Nothing moves until you dispatch the transfer.</p>
      </div>
      {active.length < 2 ? (
        <p className="card p-5 text-sm">You need at least two active warehouses. <Link href="/admin/warehouses" className="text-leaf-700 underline">Add a warehouse</Link></p>
      ) : (
        <form method="get" className="card flex flex-wrap items-end gap-3 p-5">
          <div><label className="label" htmlFor="from">From</label>
            <select id="from" name="from" defaultValue={from?.id ?? ""} className="input" required>
              <option value="" disabled>Choose…</option>
              {all.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}{w.isActive ? "" : " (off)"}</option>)}
            </select>
          </div>
          <div><label className="label" htmlFor="to">To</label>
            <select id="to" name="to" defaultValue={to?.id ?? ""} className="input" required>
              <option value="" disabled>Choose…</option>
              {active.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
            </select>
          </div>
          <button className="btn-ghost">Show stock</button>
        </form>
      )}

      {from && to && (
        batches.length === 0 ? (
          <p className="card p-5 text-sm text-ink-soft">{from.code} has no sellable stock to send.</p>
        ) : (
          <ActionForm action={createTransfer} submitLabel="Save transfer" pendingLabel="Saving…" className="card grid gap-4 p-5">
            <input type="hidden" name="fromId" value={from.id} />
            <input type="hidden" name="toId" value={to.id} />
            <h2 className="font-bold"><span className="font-mono">{from.code}</span> → <span className="font-mono">{to.code}</span></h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <caption className="sr-only">Batches in {from.name}</caption>
                <thead className="text-left text-xs uppercase text-ink-soft">
                  <tr><th scope="col" className="py-2">Product</th><th scope="col">Batch</th><th scope="col">Expiry</th><th scope="col" className="text-right">On hand</th><th scope="col" className="text-right">Send</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {batches.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2">{b.variant.product.name} <span className="text-ink-soft">· {b.variant.label}</span></td>
                      <td className="py-2 font-mono">{b.batchNo}</td>
                      <td className="py-2">{b.expiryDate.toLocaleDateString("en-IN")}</td>
                      <td className="tnum py-2 text-right">{b.qtyOnHand}</td>
                      <td className="py-2 text-right">
                        <label className="sr-only" htmlFor={`q-${b.id}`}>Units of batch {b.batchNo} to send</label>
                        <input id={`q-${b.id}`} name={`qty_${b.id}`} type="number" min={0} max={b.qtyOnHand} className="input tnum ml-auto w-24 py-1" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div><label className="label" htmlFor="note">Note <span className="font-normal normal-case">(optional, e.g. vehicle or courier)</span></label><input id="note" name="note" maxLength={300} className="input" /></div>
          </ActionForm>
        )
      )}
    </div>
  );
}
