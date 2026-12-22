import Link from "next/link";
import { db } from "@/lib/core/db";
import { isTransferStatus, TRANSFER_STATUS } from "@/lib/inventory/warehouseRules";
import { pageGuard } from "../../guard";
import { RowActions } from "../../RowActions";

export const metadata = { title: "Stock transfers" };

const fmt = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

export default async function Transfers({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await pageGuard("inventory");
  const { status } = await searchParams;
  const filter = status && isTransferStatus(status) ? status : undefined;
  const [rows, warehouseCount] = await Promise.all([
    db.stockTransfer.findMany({
      where: filter ? { status: filter } : {},
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { from: { select: { code: true } }, to: { select: { code: true } }, items: { select: { qty: true, qtyReceived: true } } },
    }),
    db.warehouse.count({ where: { isActive: true } }),
  ]);

  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/warehouses" className="text-sm text-leaf-700 underline">← Warehouses</Link>
          <h1 className="page-title">Stock transfers</h1>
          <p className="mt-1 text-sm text-ink-soft">Draft → dispatched (stock leaves and is off sale while in transit) → received (stock is on sale in the new warehouse).</p>
        </div>
        {warehouseCount > 1 ? <Link href="/admin/warehouses/transfers/new" className="btn-primary">New transfer</Link> : <p className="text-sm text-ink-soft">Add a second warehouse to transfer stock.</p>}
      </div>
      <nav aria-label="Filter by status" className="flex flex-wrap gap-2 text-sm">
        <Link href="/admin/warehouses/transfers" className={`pill ${!filter ? "bg-ink text-white" : "bg-line text-ink"}`}>All</Link>
        {Object.entries(TRANSFER_STATUS).map(([k, v]) => (
          <Link key={k} href={`/admin/warehouses/transfers?status=${k}`} className={`pill ${filter === k ? "bg-ink text-white" : "bg-line text-ink"}`}>{v.label}</Link>
        ))}
      </nav>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="sr-only">Stock transfers</caption>
          <thead className="text-left text-xs uppercase text-ink-soft">
            <tr><th scope="col" className="px-5 py-2">Transfer</th><th scope="col">Route</th><th scope="col">Status</th><th scope="col" className="text-right">Units</th><th scope="col" className="px-5">Created</th><th scope="col" className="row-actions px-4">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 && <tr><td colSpan={6} className="px-5 py-4 text-ink-soft">No transfers{filter ? " with this status" : " yet"}.</td></tr>}
            {rows.map((t) => {
              const st = isTransferStatus(t.status) ? TRANSFER_STATUS[t.status] : { label: t.status, cls: "bg-line" };
              const sent = t.items.reduce((s, i) => s + i.qty, 0);
              const got = t.items.reduce((s, i) => s + (i.qtyReceived ?? 0), 0);
              return (
                <tr key={t.id}>
                  <td className="px-5 py-2"><Link href={`/admin/warehouses/transfers/${t.id}`} className="font-mono font-semibold text-leaf-700 underline">{t.number}</Link></td>
                  <td className="py-2 font-mono">{t.from.code} → {t.to.code}</td>
                  <td className="py-2"><span className={`pill ${st.cls}`}>{st.label}</span></td>
                  <td className="tnum py-2 text-right">{t.status === "RECEIVED" && got !== sent ? `${got} of ${sent}` : sent}</td>
                  <td className="px-5 py-2">{fmt(t.createdAt)}</td>
                  <td className="row-actions px-4 py-2"><RowActions label={`transfer ${t.number}`} view={`/admin/warehouses/transfers/${t.id}`} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
