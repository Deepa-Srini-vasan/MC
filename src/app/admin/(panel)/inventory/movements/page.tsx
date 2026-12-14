import Link from "next/link";
import { db } from "@/lib/db";
import { pageGuard } from "../../guard";
import { MOVEMENT_REASON_LABEL, MOVEMENT_REASON_PILL, filterQuery, movementInclude, movementsWhere, parseMovementFilters } from "../ledger";

export const metadata = { title: "Stock movements" };

const PAGE = 100;
const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export default async function Movements({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("inventory");
  const sp = await searchParams;
  const f = parseMovementFilters(sp);
  const page = Math.max(1, Math.min(1000, Number(Array.isArray(sp.page) ? sp.page[0] : sp.page) || 1));
  const where = movementsWhere(f);
  const [rows, total, sums, products] = await Promise.all([
    db.stockMovement.findMany({ where, include: movementInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE, take: PAGE }),
    db.stockMovement.count({ where }),
    db.stockMovement.groupBy({ by: ["reason"], where, _sum: { qty: true } }),
    db.product.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const orderIds = [...new Set(rows.map((m) => m.orderId).filter((x): x is string => !!x))];
  const orders = orderIds.length ? await db.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, number: true } }) : [];
  const orderNo = new Map(orders.map((o) => [o.id, o.number]));
  const qs = filterQuery(f);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const pageHref = (p: number) => `/admin/inventory/movements?${[qs, `page=${p}`].filter(Boolean).join("&")}`;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <Link href="/admin/inventory" className="text-sm text-leaf-700 underline">← Inventory</Link>
          <h1 className="text-2xl font-bold">Stock movements</h1>
          <p className="text-sm text-ink-soft">Every unit received, sold, released, adjusted or recalled, newest first.</p>
        </div>
        <a href={`/api/admin/inventory/export${qs ? `?${qs}` : ""}`} className="btn-ghost">Download CSV</a>
      </div>

      <form className="card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto_auto]" aria-label="Filter movements">
        <div>
          <label className="label" htmlFor="f-reason">Reason</label>
          <select id="f-reason" name="reason" defaultValue={f.reason ?? ""} className="input">
            <option value="">All reasons</option>
            {Object.entries(MOVEMENT_REASON_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="f-product">Product</label>
          <select id="f-product" name="product" defaultValue={f.product ?? ""} className="input">
            <option value="">All products</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div><label className="label" htmlFor="f-from">From</label><input id="f-from" name="from" type="date" defaultValue={f.from} className="input" /></div>
        <div><label className="label" htmlFor="f-to">To</label><input id="f-to" name="to" type="date" defaultValue={f.to} className="input" /></div>
        <div className="flex items-end gap-2">
          <button className="btn-primary">Filter</button>
          {qs && <Link href="/admin/inventory/movements" className="btn-ghost">Clear</Link>}
        </div>
      </form>

      {sums.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-sm" aria-label="Totals for these filters">
          {sums.map((s) => (
            <li key={s.reason} className="card px-3 py-2">
              <span className={`pill ${MOVEMENT_REASON_PILL[s.reason] ?? "bg-line"}`}>{MOVEMENT_REASON_LABEL[s.reason] ?? s.reason}</span>{" "}
              <span className="tnum font-semibold">{(s._sum.qty ?? 0) > 0 ? "+" : ""}{s._sum.qty ?? 0}</span>
            </li>
          ))}
        </ul>
      )}

      <section className="card overflow-hidden">
        {rows.length === 0 ? <p className="p-5 text-sm text-ink-soft">No stock movements match these filters.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <caption className="sr-only">Stock movements</caption>
              <thead className="text-left text-xs uppercase text-ink-soft">
                <tr><th scope="col" className="px-5 py-2">When</th><th scope="col">Product</th><th scope="col">Batch</th><th scope="col">Reason</th><th scope="col" className="text-right">Change</th><th scope="col" className="pl-5">Order</th><th scope="col">Note</th><th scope="col" className="px-5">By</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-5 py-2">{when(m.createdAt)}</td>
                    <td>{m.batch.variant.product.name} <span className="text-ink-soft">· {m.batch.variant.label}</span></td>
                    <td><Link href={`/admin/inventory/${m.batch.id}`} className="font-mono text-leaf-700 underline">{m.batch.batchNo}</Link></td>
                    <td><span className={`pill ${MOVEMENT_REASON_PILL[m.reason] ?? "bg-line"}`}>{MOVEMENT_REASON_LABEL[m.reason] ?? m.reason}</span></td>
                    <td className={`tnum text-right font-semibold ${m.qty < 0 ? "text-red-700" : m.qty > 0 ? "text-leaf-700" : "text-ink-soft"}`}>{m.qty > 0 ? "+" : ""}{m.qty}</td>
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

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          {page > 1 ? <Link href={pageHref(page - 1)} className="btn-ghost">← Newer</Link> : <span />}
          <span className="text-ink-soft">Page {page} of {pages} · {total} movements</span>
          {page < pages ? <Link href={pageHref(page + 1)} className="btn-ghost">Older →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
