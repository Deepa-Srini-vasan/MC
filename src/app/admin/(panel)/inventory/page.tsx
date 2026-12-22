import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { lastStockAlert, EXPIRY_WARN_DAYS } from "@/lib/inventory/stockAlerts";
import { addBatch, adjustBatch } from "../../actions";
import { setLowStockAt, sendStockAlertNow } from "../../inventoryActions";
import { ROLE_ACCESS } from "@/lib/auth/auth";
import { pageGuard } from "../guard";
import { InvForm } from "./InvForm";
import { onOrderByVariant } from "@/lib/inventory/purchasing";
import { listWarehouses } from "@/lib/inventory/warehouses";

export const metadata = { title: "Inventory" };

export default async function Inventory({ searchParams }: { searchParams: Promise<{ batch?: string; warehouse?: string }> }) {
  const me = await pageGuard("inventory");
  const canImport = !!ROLE_ACCESS[me.role]?.includes("products"); // CSV import needs Products access too
  const { batch, warehouse } = await searchParams;
  // Old "batch trace" links now open the recall screen, which shows the same list and more.
  if (batch) redirect(`/admin/inventory/recall?q=${encodeURIComponent(batch.slice(0, 40))}`);
  const now = new Date();
  const soon = new Date(Date.now() + EXPIRY_WARN_DAYS * 86400000);
  const warehouses = await listWarehouses();
  const wh = warehouses.find((w) => w.id === warehouse) ?? null; // filter: one warehouse's batches only
  const whCode = new Map(warehouses.map((w) => [w.id, w.code]));
  const activeWh = warehouses.filter((w) => w.isActive);
  const multi = warehouses.length > 1;
  const [variants, lastAlert] = await Promise.all([
    db.variant.findMany({
      orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }],
      include: { product: { select: { name: true } }, batches: { where: wh ? { warehouseId: wh.id } : {}, orderBy: [{ expiryDate: "asc" }, { warehouseId: "asc" }] } },
    }),
    lastStockAlert(),
  ]);
  const onOrder = await onOrderByVariant(); // units still due on sent / partly received purchase orders
  const waitingFor = new Map((await db.stockAlert.groupBy({ by: ["variantId"], where: { notifiedAt: null }, _count: { _all: true } })).map((g) => [g.variantId, g._count._all]));
  const today = now.toISOString().slice(0, 10);
  const lowCount = variants.filter((v) => v.isActive && sellableOf(v.batches, now) <= v.lowStockAt).length;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="page-title">Inventory & batches</h1>
          <p className="text-sm text-ink-soft">Orders take stock from the batch that expires first{multi ? ", in the warehouse that ships to the customer’s state first" : ""}. Expired and recalled batches are never sold.</p>
          {multi && (
            <nav aria-label="Warehouse" className="mt-1 flex flex-wrap gap-2 text-sm">
              <Link href="/admin/inventory" className={`pill ${!wh ? "bg-ink text-white" : "bg-line text-ink"}`}>All warehouses</Link>
              {warehouses.map((w) => <Link key={w.id} href={`/admin/inventory?warehouse=${w.id}`} className={`pill ${wh?.id === w.id ? "bg-ink text-white" : "bg-line text-ink"}`}>{w.code}</Link>)}
            </nav>
          )}
        </div>
        <nav aria-label="Inventory tools" className="flex flex-wrap gap-2">
          <Link href="/admin/inventory/expiry" className="btn-ghost">Expiry report</Link>
          <Link href="/admin/purchase-orders" className="btn-ghost">Purchase orders</Link>
          <Link href="/admin/warehouses" className="btn-ghost">Warehouses</Link>
          <Link href="/admin/packaging" className="btn-ghost">Packaging</Link>
          <Link href="/admin/inventory/movements" className="btn-ghost">Stock movements</Link>
          <Link href="/admin/inventory/recall" className="btn-ghost">Recall a batch</Link>
          {canImport && <Link href="/admin/import?kind=stock" className="btn-ghost">Import batches (CSV)</Link>}
        </nav>
      </div>

      <section className="card flex flex-wrap items-center justify-between gap-3 p-5" aria-labelledby="alerts-h">
        <div className="grid gap-0.5">
          <h2 id="alerts-h" className="font-bold">Stock alerts</h2>
          <p className="text-sm text-ink-soft">
            <span className="tnum font-semibold text-ink">{lowCount}</span> pack size{lowCount === 1 ? "" : "s"} at or below their alert level.{" "}
            {lastAlert ? <>Last alert sent {lastAlert.sentAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}.</> : "No alert sent yet."}
            {" "}Alerts also go out automatically from the scheduled job, at most once a day for the same items.
          </p>
        </div>
        <InvForm action={sendStockAlertNow} submitLabel="Send alert now" pendingLabel="Sending…" buttonClass="btn-ghost" className="flex flex-wrap items-center gap-2" />
      </section>

      {variants.map((v) => {
        const sellable = sellableOf(v.batches, now);
        const low = sellable <= v.lowStockAt;
        return (
          <section key={v.id} className="card overflow-hidden" aria-labelledby={`v-${v.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
              <h2 id={`v-${v.id}`} className="font-semibold">
                {v.product.name} <span className="font-normal text-ink-soft">· {v.label} · <span className="font-mono text-xs">{v.sku}</span></span>
                {!v.isActive && <span className="pill ml-2 bg-line text-ink-soft">Off sale</span>}
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                <span className={`tnum text-sm font-bold ${sellable === 0 ? "text-red-700" : low ? "text-grain-700" : "text-leaf-700"}`}>
                  {sellable} sellable{wh ? ` in ${wh.code}` : ""}{low && sellable > 0 && !wh ? " · low" : ""}
                </span>
                {onOrder.get(v.id) ? <Link href="/admin/purchase-orders" className="pill bg-leaf-100 text-leaf-800 hover:underline">On order: {onOrder.get(v.id)}</Link> : null}
                {waitingFor.get(v.id) ? <Link href="/admin/stock-alerts" className="pill bg-grain-100 text-grain-700 hover:underline">{waitingFor.get(v.id)} waiting for restock</Link> : null}
                <InvForm action={setLowStockAt} submitLabel="Save" buttonClass="text-xs font-semibold text-leaf-700 underline" className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="variantId" value={v.id} />
                  <label htmlFor={`low-${v.id}`} className="text-xs text-ink-soft">Alert at</label>
                  <input id={`low-${v.id}`} name="lowStockAt" type="number" min={0} max={100000} defaultValue={v.lowStockAt} className="input tnum w-20 py-1" />
                </InvForm>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-sm">
                <caption className="sr-only">Batches of {v.product.name} {v.label}</caption>
                <thead className="text-left text-xs uppercase text-ink-soft">
                  <tr>
                    <th scope="col" className="px-5 py-2">Batch</th>{multi && <th scope="col">Warehouse</th>}<th scope="col">Mfg</th><th scope="col">Expiry</th>
                    <th scope="col" className="text-right">Cost/unit</th><th scope="col" className="text-right">Received</th>
                    <th scope="col" className="px-5">On hand · adjust</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {v.batches.length === 0 && <tr><td colSpan={multi ? 7 : 6} className="px-5 py-3 text-ink-soft">{wh ? `No batches in ${wh.code}.` : "No stock received yet."}</td></tr>}
                  {v.batches.map((b) => {
                    const expired = b.expiryDate <= now;
                    const near = !expired && b.expiryDate <= soon;
                    return (
                      <tr key={b.id} className={b.recalledAt ? "bg-red-50" : expired ? "bg-red-50/60" : ""}>
                        <td className="px-5 py-2 align-top">
                          <Link href={`/admin/inventory/${b.id}`} className="font-mono font-semibold text-leaf-700 underline">{b.batchNo}</Link>
                          <span className="block text-xs text-ink-soft">History</span>
                        </td>
                        {multi && <td className="align-top py-2 font-mono text-xs">{whCode.get(b.warehouseId) ?? "?"}</td>}
                        <td className="align-top py-2">{b.mfgDate.toLocaleDateString("en-IN")}</td>
                        <td className="align-top py-2">
                          {b.expiryDate.toLocaleDateString("en-IN")}{" "}
                          {b.recalledAt && <span className="pill bg-red-100 text-red-800">Recalled</span>}
                          {expired && <span className="pill bg-red-100 text-red-800">Expired</span>}
                          {near && <span className="pill bg-grain-100 text-grain-700">Expiring soon</span>}
                        </td>
                        <td className="tnum py-2 text-right align-top">{b.costPaise != null ? rupees(b.costPaise, { decimals: true }) : <span className="text-ink-faint">—</span>}</td>
                        <td className="tnum py-2 text-right align-top">{b.qtyReceived}</td>
                        <td className="px-5 py-2 align-top">
                          {b.recalledAt ? (
                            <p className="text-xs text-red-800">
                              <span className="tnum font-semibold">{b.qtyOnHand}</span> on hand · quarantined.{" "}
                              <Link href={`/admin/inventory/recall?batch=${b.id}`} className="underline">Recall details</Link>
                            </p>
                          ) : (
                            <InvForm action={adjustBatch} submitLabel="Update" buttonClass="text-xs font-semibold text-leaf-700 underline" className="flex flex-wrap items-center gap-2">
                              <input type="hidden" name="id" value={b.id} />
                              <label className="sr-only" htmlFor={`q-${b.id}`}>On hand for batch {b.batchNo}</label>
                              <input id={`q-${b.id}`} name="qtyOnHand" type="number" min={0} defaultValue={b.qtyOnHand} className="input tnum w-20 py-1" required />
                              <label className="sr-only" htmlFor={`r-${b.id}`}>Reason</label>
                              <select id={`r-${b.id}`} name="reason" className="input w-40 py-1" defaultValue="COUNT">
                                <option value="COUNT">Count correction</option>
                                <option value="DAMAGE">Damaged</option>
                                <option value="EXPIRE">Expired</option>
                                <option value="OTHER">Other (add note)</option>
                              </select>
                              <label className="sr-only" htmlFor={`n-${b.id}`}>Note</label>
                              <input id={`n-${b.id}`} name="note" maxLength={300} placeholder="Note" className="input w-36 py-1" />
                            </InvForm>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <InvForm action={addBatch} submitLabel="Receive stock" pendingLabel="Receiving…" resetOnOk className={`grid items-end gap-2 border-t border-line bg-leaf-50/50 px-5 py-3 ${activeWh.length > 1 ? "sm:grid-cols-[1fr_1fr_1fr_1fr_1fr_1fr_auto]" : "sm:grid-cols-[1fr_1fr_1fr_1fr_1fr_auto]"}`}>
              <input type="hidden" name="variantId" value={v.id} />
              {activeWh.length > 1 && (
                <div><label className="label" htmlFor={`wh-${v.id}`}>Into</label>
                  <select id={`wh-${v.id}`} name="warehouseId" defaultValue={wh?.isActive ? wh.id : activeWh[0].id} className="input">
                    {activeWh.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}
                  </select>
                </div>
              )}
              <div><label className="label" htmlFor={`bn-${v.id}`}>New batch no.</label><input id={`bn-${v.id}`} name="batchNo" className="input font-mono uppercase" required /></div>
              <div><label className="label" htmlFor={`mf-${v.id}`}>Mfg date</label><input id={`mf-${v.id}`} name="mfgDate" type="date" max={today} className="input" required /></div>
              <div><label className="label" htmlFor={`ex-${v.id}`}>Expiry date</label><input id={`ex-${v.id}`} name="expiryDate" type="date" min={today} className="input" required /></div>
              <div><label className="label" htmlFor={`qt-${v.id}`}>Quantity</label><input id={`qt-${v.id}`} name="qty" type="number" min={1} className="input" required /></div>
              <div><label className="label" htmlFor={`co-${v.id}`}>Cost per unit ₹ <span className="font-normal normal-case">(optional)</span></label><input id={`co-${v.id}`} name="cost" type="number" min={0} step="0.01" inputMode="decimal" className="input tnum" placeholder={v.costPaise != null ? String(v.costPaise / 100) : ""} /></div>
            </InvForm>
          </section>
        );
      })}
    </div>
  );
}

function sellableOf(batches: { expiryDate: Date; recalledAt: Date | null; qtyOnHand: number }[], now: Date) {
  return batches.filter((b) => b.expiryDate > now && !b.recalledAt).reduce((s, b) => s + b.qtyOnHand, 0);
}
