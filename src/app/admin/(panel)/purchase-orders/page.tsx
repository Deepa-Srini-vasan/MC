import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db, ci } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { OPEN_PO_STATUSES, PO_STATUSES, PO_STATUS_LABEL, PO_STATUS_PILL, billedPaise, fmtDay, purchasingStats, startOfTodayIst } from "@/lib/inventory/purchasing";
import { pageGuard } from "../guard";
import { Icon } from "../icons";
import { deletePurchaseOrder } from "../../deleteActions";
import { RowActions } from "../RowActions";

export const metadata = { title: "Purchase orders" };

const PER_PAGE = 50;
const TABS = ["OPEN", ...PO_STATUSES, "ALL"];
const TAB_LABEL: Record<string, string> = { OPEN: "On order", ALL: "All", ...PO_STATUS_LABEL };

export default async function PurchaseOrders({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("inventory");
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const tab = TABS.includes(one("status")) ? one("status") : "OPEN";
  const late = one("late") === "1";
  const q = one("q").trim().slice(0, 60);
  const page = Math.max(1, Math.floor(Number(one("page")) || 1));
  const today = startOfTodayIst();

  const search: Prisma.PurchaseOrderWhereInput = q
    ? { OR: [{ number: { contains: q.toUpperCase() } }, { supplier: { name: ci(q) } }, { invoiceNo: ci(q) }] }
    : {};
  const where: Prisma.PurchaseOrderWhereInput = {
    ...search,
    ...(late ? { status: { in: OPEN_PO_STATUSES }, expectedAt: { lt: today } } : tab === "OPEN" ? { status: { in: OPEN_PO_STATUSES } } : tab === "ALL" ? {} : { status: tab }),
  };
  const [counts, lateCount, total, rows, stats] = await Promise.all([
    db.purchaseOrder.groupBy({ by: ["status"], where: search, _count: { _all: true } }),
    db.purchaseOrder.count({ where: { ...search, status: { in: OPEN_PO_STATUSES }, expectedAt: { lt: today } } }),
    db.purchaseOrder.count({ where }),
    db.purchaseOrder.findMany({
      where,
      orderBy: tab === "OPEN" || late ? [{ expectedAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] : { createdAt: "desc" },
      skip: (page - 1) * PER_PAGE,
      take: PER_PAGE,
      include: { supplier: { select: { id: true, name: true } }, items: { select: { qty: true, receivedQty: true, unitCostPaise: true, gstRatePct: true } } },
    }),
    purchasingStats(),
  ]);
  const countOf = Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Record<string, number>;
  countOf.OPEN = OPEN_PO_STATUSES.reduce((s, k) => s + (countOf[k] ?? 0), 0);
  countOf.ALL = counts.reduce((s, c) => s + c._count._all, 0);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const href = (extra: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { status: tab === "OPEN" ? undefined : tab, q: q || undefined, late: late ? "1" : undefined, ...extra };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "") p.set(k, String(v));
    const s = p.toString();
    return s ? `/admin/purchase-orders?${s}` : "/admin/purchase-orders";
  };
  const chip = (on: boolean, warn = false) => `pill border px-3 py-1 ${on ? (warn ? "border-red-700 bg-red-700 text-white" : "border-leaf-700 bg-leaf-700 text-white") : "border-line bg-white"}`;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="page-title">Purchase orders</h1>
          <p className="text-sm text-ink-soft">Order from suppliers, receive deliveries into stock as batches, and track what you owe.</p>
        </div>
        <nav aria-label="Purchasing tools" className="flex flex-wrap gap-2">
          <Link href="/admin/suppliers" className="btn-ghost">Suppliers</Link>
          <Link href="/admin/inventory" className="btn-ghost">Inventory</Link>
          <Link href="/admin/purchase-orders/new" className="btn-primary">New purchase order</Link>
        </nav>
      </div>

      <dl className="tnum grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon="rupee" label="Owed to suppliers" value={rupees(stats.owed)} href="/admin/suppliers" />
        <Tile icon="clock" label="Overdue to pay" value={rupees(stats.overdue)} warn={stats.overdue > 0} href="/admin/suppliers" />
        <Tile icon="truck" label="Deliveries due this week" value={String(stats.dueThisWeek)} sub={stats.lateDeliveries ? `${stats.lateDeliveries} late` : undefined} warn={stats.lateDeliveries > 0} href={href({ status: undefined, late: "1", page: undefined })} />
        <Tile icon="box" label={`Received in ${stats.monthLabel}`} value={rupees(stats.receivedThisMonth)} sub="incl. GST" />
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
          {TABS.map((s) => (
            <Link key={s} href={href({ status: s === "OPEN" ? undefined : s, late: undefined, page: undefined })} className={chip(!late && tab === s)} aria-current={!late && tab === s ? "page" : undefined}>
              {TAB_LABEL[s]} <span className="tnum ml-1 opacity-75">{countOf[s] ?? 0}</span>
            </Link>
          ))}
          <Link href={href({ status: undefined, late: "1", page: undefined })} className={chip(late, true)} aria-current={late ? "page" : undefined}>
            Late deliveries <span className="tnum ml-1 opacity-75">{lateCount}</span>
          </Link>
        </nav>
        <form className="flex w-full gap-2 sm:w-auto" aria-label="Search purchase orders">
          {tab !== "OPEN" && <input type="hidden" name="status" value={tab} />}
          {late && <input type="hidden" name="late" value="1" />}
          <label htmlFor="poq" className="sr-only">Search</label>
          <input id="poq" name="q" defaultValue={q} className="input sm:w-64" placeholder="PO number, supplier or invoice no." />
          <button className="btn-ghost">Search</button>
        </form>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <caption className="sr-only">Purchase orders</caption>
          <thead className="border-b border-line text-left text-xs uppercase">
            <tr>
              <th scope="col" className="px-4 py-3">PO</th><th scope="col">Supplier</th><th scope="col">Status</th><th scope="col">Expected</th>
              <th scope="col" className="text-right">Received</th><th scope="col" className="text-right">Total</th><th scope="col" className="px-4 text-right">To pay</th><th scope="col" className="row-actions px-4">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((p) => {
              const ordered = p.items.reduce((s, i) => s + i.qty, 0);
              const got = p.items.reduce((s, i) => s + Math.min(i.qty, i.receivedQty), 0);
              const billed = billedPaise(p);
              const due = billed - p.paidPaise;
              const lateRow = OPEN_PO_STATUSES.includes(p.status) && p.expectedAt && p.expectedAt < today;
              const payLate = due > 0 && p.dueDate && p.dueDate < today;
              return (
                <tr key={p.id} className="hover:bg-leaf-50">
                  <td className="px-4 py-3">
                    <Link href={`/admin/purchase-orders/${p.id}`} className="font-semibold text-leaf-700 hover:underline">{p.number}</Link>
                    <span className="block text-xs text-ink-faint">{fmtDay(p.createdAt)}{p.invoiceNo ? ` · inv ${p.invoiceNo}` : ""}</span>
                  </td>
                  <td><Link href={`/admin/suppliers/${p.supplier.id}`} className="hover:underline">{p.supplier.name}</Link></td>
                  <td><span className={`pill ${PO_STATUS_PILL[p.status]}`}>{PO_STATUS_LABEL[p.status]}</span></td>
                  <td className={lateRow ? "font-semibold text-red-700" : ""}>{fmtDay(p.expectedAt)}{lateRow ? " · late" : ""}</td>
                  <td className="tnum text-right">{got}/{ordered}</td>
                  <td className="tnum text-right">{rupees(p.totalPaise, { decimals: true })}</td>
                  <td className={`tnum px-4 text-right ${payLate ? "font-semibold text-red-700" : ""}`}>
                    {due > 0 ? rupees(due, { decimals: true }) : "–"}
                    {payLate && <span className="block text-xs">due {fmtDay(p.dueDate)}</span>}
                  </td>
                  <td className="row-actions px-4">
                    <RowActions label={`purchase order ${p.number}`} view={`/admin/purchase-orders/${p.id}`}
                      edit={p.status === "DRAFT" ? `/admin/purchase-orders/${p.id}/edit` : undefined}
                      del={p.status === "DRAFT" ? { action: deletePurchaseOrder, id: p.id, confirm: `Delete the draft ${p.number}? This can't be undone.` } : undefined} />
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-ink-soft">{q ? "No purchase orders match your search." : late ? "No late deliveries." : "No purchase orders here."}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-end gap-2 text-sm">
          {page > 1 && <Link href={href({ page: page - 1 > 1 ? page - 1 : undefined })} className="btn-ghost px-3 py-1.5">← Previous</Link>}
          <span className="tnum px-2">Page {page} of {pages}</span>
          {page < pages && <Link href={href({ page: page + 1 })} className="btn-ghost px-3 py-1.5">Next →</Link>}
        </nav>
      )}
    </div>
  );
}

function Tile({ icon, label, value, sub, warn, href }: { icon: string; label: string; value: string; sub?: string; warn?: boolean; href?: string }) {
  return (
    <div className={`card relative flex items-center gap-3 p-4 ${href ? "hover:ring-2 hover:ring-leaf-100" : ""}`}>
      <span className={`clay h-10 w-10 shrink-0 ${warn ? "bg-red-100 text-red-700" : "bg-leaf-100 text-leaf-700"}`} aria-hidden><Icon name={icon} /></span>
      <div>
        <dt className="text-xs text-ink-soft">{href ? <Link href={href} className="after:absolute after:inset-0 hover:underline">{label}</Link> : label}</dt>
        <dd className={`text-xl font-bold ${warn ? "text-red-700" : ""}`}>{value}</dd>
        {sub && <dd className={`text-xs ${warn ? "font-semibold text-red-700" : "text-ink-faint"}`}>{sub}</dd>}
      </div>
    </div>
  );
}
