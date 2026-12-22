import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db, ci } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../guard";
import { OPEN_STATUSES, RETURN_REASON_LABEL, RETURN_STATUS_LABEL, RETURN_TYPE_LABEL, returnStats } from "@/lib/orders/returns";
import { RowActions } from "../RowActions";
import { PAYMENT_METHOD_LABEL } from "../orders/filters";

export const metadata = { title: "Returns & exchanges" };

const PER_PAGE = 50;
const TABS = ["OPEN", ...Object.keys(RETURN_STATUS_LABEL), "ALL"];
const TAB_LABEL: Record<string, string> = { OPEN: "Needs action", ALL: "All", ...RETURN_STATUS_LABEL };

export default async function Returns({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await pageGuard("orders");
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const tab = TABS.includes(one("status")) ? one("status") : "OPEN";
  const q = one("q").trim().slice(0, 60);
  const days = one("days") === "90" ? 90 : 30;
  const page = Math.max(1, Math.floor(Number(one("page")) || 1));

  const search: Prisma.ReturnRequestWhereInput = q
    ? { OR: [{ number: { contains: q.toUpperCase() } }, { order: { number: { contains: q.toUpperCase() } } }, { order: { shipPhone: { contains: q } } }, { order: { shipName: ci(q) } }] }
    : {};
  const where: Prisma.ReturnRequestWhereInput = {
    ...search,
    ...(tab === "OPEN" ? { status: { in: OPEN_STATUSES } } : tab === "ALL" ? {} : { status: tab }),
  };
  const [counts, total, rows, stats] = await Promise.all([
    db.returnRequest.groupBy({ by: ["status"], where: search, _count: { _all: true } }),
    db.returnRequest.count({ where }),
    db.returnRequest.findMany({
      where,
      orderBy: { createdAt: tab === "OPEN" ? "asc" : "desc" },
      skip: (page - 1) * PER_PAGE,
      take: PER_PAGE,
      include: { order: { select: { number: true, shipName: true, shipPhone: true, paymentMethod: true } }, _count: { select: { items: true, photos: true } } },
    }),
    returnStats(days),
  ]);
  const countOf = Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Record<string, number>;
  countOf.OPEN = OPEN_STATUSES.reduce((s, k) => s + (countOf[k] ?? 0), 0);
  countOf.ALL = counts.reduce((s, c) => s + c._count._all, 0);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const href = (extra: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { status: tab === "OPEN" ? undefined : tab, q: q || undefined, days: days === 30 ? undefined : days, ...extra };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "") p.set(k, String(v));
    const s = p.toString();
    return s ? `/admin/returns?${s}` : "/admin/returns";
  };
  const chip = (s: string) => `pill border px-3 py-1 ${tab === s ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`;
  const now = Date.now();

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Returns & exchanges</h1>
        <form className="flex gap-2" aria-label="Search returns">
          {tab !== "OPEN" && <input type="hidden" name="status" value={tab} />}
          <label htmlFor="rq" className="sr-only">Search</label>
          <input id="rq" name="q" defaultValue={q} className="input w-64" placeholder="RET / order number, name or phone" />
          <button className="btn-ghost">Search</button>
        </form>
      </div>

      <section className="card grid gap-4 p-5" aria-labelledby="ret-stats">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="ret-stats" className="font-bold">Last {days} days</h2>
          <nav className="flex gap-2 text-sm" aria-label="Report period">
            <Link href={href({ days: undefined })} className={`pill border px-3 py-1 ${days === 30 ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`}>30 days</Link>
            <Link href={href({ days: 90 })} className={`pill border px-3 py-1 ${days === 90 ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`}>90 days</Link>
          </nav>
        </div>
        <dl className="tnum grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div className="rounded-lg bg-leaf-50 p-3"><dt className="text-xs text-ink-soft">Return rate</dt><dd className="text-xl font-bold">{stats.rate === null ? "–" : `${(stats.rate * 100).toFixed(1)}%`}</dd><dd className="text-xs text-ink-faint">{stats.requests} requests ÷ {stats.delivered} delivered</dd></div>
          <div className="rounded-lg bg-leaf-50 p-3"><dt className="text-xs text-ink-soft">Avg. time to resolve</dt><dd className="text-xl font-bold">{stats.avgResolutionDays === null ? "–" : `${stats.avgResolutionDays.toFixed(1)} days`}</dd></div>
          <div className="rounded-lg bg-leaf-50 p-3"><dt className="text-xs text-ink-soft">Refunded (money)</dt><dd className="text-xl font-bold">{rupees(stats.refundMoneyPaise)}</dd></div>
          <div className="rounded-lg bg-leaf-50 p-3"><dt className="text-xs text-ink-soft">Refunded as points</dt><dd className="text-xl font-bold">{stats.refundPoints}</dd></div>
        </dl>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="label">By reason</h3>
            {stats.byReason.length === 0 ? <p className="text-sm text-ink-faint">No requests.</p> : (
              <ul className="grid gap-1 text-sm">
                {stats.byReason.map(([k, n]) => <li key={k} className="flex justify-between gap-2"><span>{RETURN_REASON_LABEL[k] ?? k}</span><span className="tnum font-semibold">{n}</span></li>)}
              </ul>
            )}
          </div>
          <div>
            <h3 className="label">Top products (units)</h3>
            {stats.topProducts.length === 0 ? <p className="text-sm text-ink-faint">No requests.</p> : (
              <ul className="grid gap-1 text-sm">
                {stats.topProducts.map(([k, n]) => <li key={k} className="flex justify-between gap-2"><span>{k}</span><span className="tnum font-semibold">{n}</span></li>)}
              </ul>
            )}
          </div>
        </div>
      </section>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        {TABS.map((s) => (
          <Link key={s} href={href({ status: s === "OPEN" ? undefined : s, page: undefined })} className={chip(s)} aria-current={tab === s ? "page" : undefined}>
            {TAB_LABEL[s]} <span className="tnum ml-1 opacity-75">{countOf[s] ?? 0}</span>
          </Link>
        ))}
      </nav>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-4 py-3">Request</th><th>Order</th><th>Customer</th><th>Type · reason</th><th>Status</th><th className="text-right">Age</th><th className="px-4 text-right">Value</th><th scope="col" className="row-actions px-4">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => {
              const age = Math.floor((now - +r.createdAt) / 86_400_000);
              return (
                <tr key={r.id} className="hover:bg-leaf-50">
                  <td className="px-4 py-3"><Link href={`/admin/returns/${r.id}`} className="font-semibold text-leaf-700 hover:underline">{r.number}</Link>
                    <span className="block text-xs text-ink-faint">{r._count.items} item{r._count.items === 1 ? "" : "s"}{r._count.photos ? ` · ${r._count.photos} photo${r._count.photos === 1 ? "" : "s"}` : ""}</span></td>
                  <td><Link href={`/admin/orders/${r.orderId}`} className="hover:underline">{r.order.number}</Link><span className="block text-xs text-ink-faint">{PAYMENT_METHOD_LABEL[r.order.paymentMethod] ?? r.order.paymentMethod}</span></td>
                  <td>{r.order.shipName}<span className="tnum block text-xs text-ink-faint">{r.order.shipPhone}</span></td>
                  <td>{RETURN_TYPE_LABEL[r.type]}<span className="block text-xs text-ink-faint">{RETURN_REASON_LABEL[r.reason]}</span></td>
                  <td><span className="pill bg-leaf-100 text-leaf-800">{RETURN_STATUS_LABEL[r.status] ?? r.status}</span></td>
                  <td className={`tnum text-right ${OPEN_STATUSES.includes(r.status) && age >= 3 ? "font-semibold text-red-700" : ""}`}>{age === 0 ? "today" : `${age} d`}</td>
                  <td className="tnum px-4 text-right">{r.refundPaise ? rupees(r.refundPaise) : "–"}</td>
                  <td className="row-actions px-4"><RowActions label={`return ${r.number}`} view={`/admin/returns/${r.id}`} /></td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-ink-soft">No requests here.</td></tr>}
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
