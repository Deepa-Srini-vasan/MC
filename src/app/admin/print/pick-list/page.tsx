import Link from "next/link";
import { pageGuard } from "../../(panel)/guard";
import { PrintButton } from "../PrintButton";
import { ordersForPrint, parseIds } from "../orders";
import { pickLines } from "@/lib/orders/pickList";

export const metadata = { title: "Pick list" };

/** One list of every pack to pick for the selected orders, by SKU and batch (oldest expiry first). */
export default async function PickList({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("orders");
  const ids = parseIds(await searchParams);
  const orders = ids.length ? await ordersForPrint(ids) : [];
  const lines = pickLines(orders.flatMap((o) => o.items.map((i) => ({
    sku: i.sku, productName: i.productName, variantLabel: i.variantLabel, qty: i.qty, orderNumber: o.number,
    allocations: i.allocations.map((a) => ({ qty: a.qty, batchNo: a.batch.batchNo, expiryDate: a.batch.expiryDate })),
  }))));
  const units = lines.reduce((s, l) => s + l.qty, 0);

  return (
    <div className="mx-auto max-w-3xl p-4 text-sm sm:p-8 print:max-w-none print:p-0">
      <style>{`@page { size: A4; margin: 12mm; }`}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/admin/orders" className="text-sm text-ink-soft hover:underline">← Orders</Link>
        {lines.length > 0 && <PrintButton />}
      </div>
      {orders.length === 0 ? (
        <p className="card p-6 text-center text-ink-soft">No orders found. Tick orders on the orders list and choose “Print pick list”.</p>
      ) : (
        <>
          <header className="mb-4 border-b-2 border-ink pb-3">
            <h1 className="text-2xl font-bold">Pick list</h1>
            <p>{orders.length} order{orders.length === 1 ? "" : "s"} · {lines.length} SKU{lines.length === 1 ? "" : "s"} · {units} unit{units === 1 ? "" : "s"} · printed {new Date().toLocaleString("en-IN")}</p>
            <p className="text-xs text-ink-soft">Orders: {orders.map((o) => o.number).join(", ")}</p>
          </header>
          <table className="w-full">
            <thead className="border-b border-ink text-left text-xs uppercase">
              <tr><th className="w-8 py-2">✓</th><th>SKU</th><th>Product</th><th>Batches (oldest first)</th><th className="text-right">Qty</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {lines.map((l) => (
                <tr key={l.sku} className="break-inside-avoid align-top">
                  <td className="py-2"><span className="inline-block h-4 w-4 border border-ink" /></td>
                  <td className="font-mono">{l.sku}</td>
                  <td>{l.name}<span className="block text-xs text-ink-soft">{l.label} · {l.orders.length} order{l.orders.length === 1 ? "" : "s"}</span></td>
                  <td className="text-xs">{l.batches.length ? l.batches.map((b) => <span key={b.batchNo} className="block">{b.batchNo} · exp {b.expiryDate.toLocaleDateString("en-IN")} · <b>{b.qty}</b></span>) : <span className="text-ink-soft">Not allocated yet</span>}</td>
                  <td className="tnum text-right text-lg font-bold">{l.qty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
