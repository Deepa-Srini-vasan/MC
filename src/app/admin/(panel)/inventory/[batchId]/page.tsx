import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { pageGuard } from "../../guard";
import { MOVEMENT_REASON_LABEL, MOVEMENT_REASON_PILL } from "../ledger";

export const metadata = { title: "Batch history" };

const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export default async function BatchHistory({ params }: { params: Promise<{ batchId: string }> }) {
  await pageGuard("inventory");
  const { batchId } = await params;
  const batch = await db.batch.findUnique({
    where: { id: batchId },
    include: {
      variant: { include: { product: { select: { name: true } } } },
      warehouse: { select: { id: true, code: true, name: true } },
      movements: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      allocations: { include: { orderItem: { select: { order: { select: { id: true, number: true, status: true, shipName: true } } } } } },
    },
  });
  if (!batch) notFound();
  const orderIds = [...new Set(batch.movements.map((m) => m.orderId).filter((x): x is string => !!x))];
  const orders = orderIds.length ? await db.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, number: true } }) : [];
  const orderNo = new Map(orders.map((o) => [o.id, o.number]));

  let running = 0;
  const rows = batch.movements.map((m) => ({ m, balance: (running += m.qty) }));
  const gap = batch.qtyOnHand - running;
  const reserved = batch.allocations.filter((a) => ["PENDING_PAYMENT", "COD_CONFIRM", "CONFIRMED", "PACKED"].includes(a.orderItem.order.status)).reduce((s, a) => s + a.qty, 0);
  const now = new Date();

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <Link href="/admin/inventory" className="text-sm text-leaf-700 underline">← Inventory</Link>
        <h1 className="page-title">
          Batch <span className="font-mono">{batch.batchNo}</span>{" "}
          {batch.recalledAt && <span className="pill bg-red-100 align-middle text-red-800">Recalled</span>}
          {batch.expiryDate <= now && <span className="pill ml-1 bg-red-100 align-middle text-red-800">Expired</span>}
        </h1>
        <p className="text-sm text-ink-soft">{batch.variant.product.name} · {batch.variant.label} · <span className="font-mono text-xs">{batch.variant.sku}</span> · in <Link href={`/admin/inventory?warehouse=${batch.warehouse.id}`} className="underline"><span className="font-mono">{batch.warehouse.code}</span> {batch.warehouse.name}</Link></p>
      </div>

      <section className="card grid gap-4 p-5 sm:grid-cols-3 lg:grid-cols-6" aria-label="Batch details">
        {[
          ["Mfg date", batch.mfgDate.toLocaleDateString("en-IN")],
          ["Expiry", batch.expiryDate.toLocaleDateString("en-IN")],
          ["Received", String(batch.qtyReceived)],
          ["On hand", String(batch.qtyOnHand)],
          ["Reserved for orders", String(reserved)],
          ["Cost per unit", batch.costPaise != null ? rupees(batch.costPaise, { decimals: true }) : batch.variant.costPaise != null ? `${rupees(batch.variant.costPaise, { decimals: true })} (pack default)` : "—"],
        ].map(([k, val]) => (
          <div key={k}><p className="text-xs font-semibold uppercase text-ink-soft">{k}</p><p className="tnum font-semibold">{val}</p></div>
        ))}
      </section>

      {batch.recalledAt && (
        <section className="card border-l-4 border-l-red-600 p-5 text-sm">
          <p><b>Recalled</b> on {when(batch.recalledAt)}: {batch.recallReason}</p>
          <p className="mt-1"><Link href={`/admin/inventory/recall?batch=${batch.id}`} className="font-semibold text-leaf-700 underline">Recall details, report and customer notices</Link></p>
        </section>
      )}

      <section className="card overflow-hidden" aria-labelledby="mv-h">
        <h2 id="mv-h" className="border-b border-line px-5 py-3 font-bold">Stock movements</h2>
        {gap !== 0 && (
          <p className="border-b border-line bg-grain-50 px-5 py-2 text-sm text-grain-700">
            The ledger adds up to {running} but the batch shows {batch.qtyOnHand} on hand ({gap > 0 ? "+" : ""}{gap}). Count the batch and correct it from the inventory page.
          </p>
        )}
        {rows.length === 0 ? <p className="p-5 text-sm text-ink-soft">No movements recorded for this batch.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="text-left text-xs uppercase text-ink-soft">
                <tr><th scope="col" className="px-5 py-2">When</th><th scope="col">Reason</th><th scope="col" className="text-right">Change</th><th scope="col" className="text-right">Balance</th><th scope="col" className="pl-5">Order</th><th scope="col">Note</th><th scope="col" className="px-5">By</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map(({ m, balance }) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-5 py-2">{when(m.createdAt)}</td>
                    <td><span className={`pill ${MOVEMENT_REASON_PILL[m.reason] ?? "bg-line"}`}>{MOVEMENT_REASON_LABEL[m.reason] ?? m.reason}</span></td>
                    <td className={`tnum text-right font-semibold ${m.qty < 0 ? "text-red-700" : m.qty > 0 ? "text-leaf-700" : "text-ink-soft"}`}>{m.qty > 0 ? "+" : ""}{m.qty}</td>
                    <td className="tnum text-right">{balance}</td>
                    <td className="pl-5">{m.orderId ? <Link href={`/admin/orders/${m.orderId}`} className="text-leaf-700 underline">{orderNo.get(m.orderId) ?? "Order"}</Link> : <span className="text-ink-faint">—</span>}</td>
                    <td className="max-w-xs text-ink-soft">{m.note}</td>
                    <td className="px-5 text-xs text-ink-soft">{m.actor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card overflow-hidden" aria-labelledby="al-h">
        <h2 id="al-h" className="border-b border-line px-5 py-3 font-bold">Orders holding units from this batch</h2>
        {batch.allocations.length === 0 ? <p className="p-5 text-sm text-ink-soft">No orders.</p> : (
          <ul className="divide-y divide-line text-sm">
            {batch.allocations.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-2 px-5 py-2.5">
                <span><Link href={`/admin/orders/${a.orderItem.order.id}`} className="font-semibold text-leaf-700 underline">{a.orderItem.order.number}</Link> · {a.orderItem.order.shipName}</span>
                <span className="tnum">× {a.qty} · {ORDER_STATUS_LABEL[a.orderItem.order.status] ?? a.orderItem.order.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
