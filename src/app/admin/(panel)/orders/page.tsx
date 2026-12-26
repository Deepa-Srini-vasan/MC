import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { pageGuard } from "../guard";
import { canWorkOrders } from "@/lib/orders/refundLimits";
import { bulkMarkConfirmed, bulkMarkPacked } from "../../orderActions";
import { bulkAddTag } from "../../orderTagActions";
import { parseFilters, baseWhere, ordersWhere, ordersOrderBy, filterQuery, PAYMENT_METHOD_LABEL, PAY_STATE_LABEL, CHANNEL_LABEL, SOURCE_LABEL, SORT_LABEL, currentSort, nextSort, type SortColumn } from "./filters";
import { SelectAll } from "./SelectAll";
import { ItemPhotos } from "./ItemPhoto";
import { TagPills, PriorityMark } from "./TagPills";
import { paymentStatusLabel } from "@/lib/orders/paymentStatus";

export const metadata = { title: "Orders" };

const PER_PAGE = 50;

export default async function Orders({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("orders");
  const work = canWorkOrders(me.role);
  const sp = await searchParams;
  const f = parseFilters(sp);
  const notice = typeof sp.notice === "string" ? sp.notice.slice(0, 600) : null;
  const where = ordersWhere(f);

  const [counts, total, allTags] = await Promise.all([
    db.order.groupBy({ by: ["status"], where: baseWhere(f), _count: { _all: true } }),
    db.order.count({ where }),
    db.orderTag.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, color: true } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.page) || 1)));
  const orders = await db.order.findMany({
    where,
    orderBy: ordersOrderBy(f),
    skip: (page - 1) * PER_PAGE,
    take: PER_PAGE,
    include: { items: { select: { productName: true, qty: true, variant: { select: { product: { select: { imageUrl: true, imageColor: true } } } } } }, tags: { orderBy: { createdAt: "asc" }, select: { tag: { select: { id: true, name: true, color: true } } } } },
  });
  const countOf = Object.fromEntries(counts.map((c) => [c.status, c._count._all]));
  const allCount = counts.reduce((s, c) => s + c._count._all, 0);
  const hasFilters = !!(f.q || f.from || f.to || f.pm || f.pay || f.channel || f.source || f.tag || f.sort);

  const chip = (s?: string) => `pill border px-3 py-1 ${f.status === s ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`;
  const href = (extra: Record<string, string | number | undefined>) => {
    const q = filterQuery(f, extra);
    return q ? `/admin/orders?${q}` : "/admin/orders";
  };
  const sorted = currentSort(f);
  const th = (column: SortColumn, label: string, className = "") => {
    const on = sorted?.column === column;
    const next = nextSort(f, column);
    return (
      <th className={className} aria-sort={on ? (sorted.dir === "asc" ? "ascending" : "descending") : undefined}>
        <Link href={href({ sort: next })} scroll={false} title={`Sort: ${next ? SORT_LABEL[next] : "Newest first"}`} className={`group/sort inline-flex items-center gap-1 whitespace-nowrap py-3 hover:text-leaf-700 ${on ? "text-leaf-800" : ""}`}>
          {label}
          <span aria-hidden className={on ? "" : "opacity-35 group-hover/sort:opacity-100"}>{on ? (sorted.dir === "asc" ? "▲" : "▼") : "↕"}</span>
        </Link>
      </th>
    );
  };
  const back = filterQuery(f, { page: page > 1 ? page : undefined });

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Orders</h1>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/admin/orders/export${filterQuery(f) ? `?${filterQuery(f)}` : ""}`} className="btn-ghost">Export to Excel (CSV)</a>
          <Link href="/admin/orders/tags" className="btn-ghost">Tags</Link>
          <Link href="/admin/orders/new" className="btn-primary">+ New order</Link>
        </div>
      </div>

      {notice && <p role="status" className="rounded-lg border border-leaf-200 bg-leaf-50 px-4 py-3 text-sm text-leaf-800">{notice}</p>}

      <form className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Filter orders">
        {f.status && <input type="hidden" name="status" value={f.status} />}
        <div className="sm:col-span-2">
          <label htmlFor="oq" className="label">Search</label>
          <input id="oq" name="q" defaultValue={f.q} className="input" placeholder="Order number, name or phone" />
        </div>
        <div>
          <label htmlFor="ofrom" className="label">From</label>
          <input id="ofrom" name="from" type="date" defaultValue={f.from} className="input" />
        </div>
        <div>
          <label htmlFor="oto" className="label">To</label>
          <input id="oto" name="to" type="date" defaultValue={f.to} className="input" />
        </div>
        <div>
          <label htmlFor="opm" className="label">Payment</label>
          <select id="opm" name="pm" defaultValue={f.pm ?? ""} className="input">
            <option value="">All methods</option>
            {Object.entries(PAYMENT_METHOD_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="opay" className="label">Refunds</label>
          <select id="opay" name="pay" defaultValue={f.pay ?? ""} className="input">
            <option value="">All orders</option>
            {Object.entries(PAY_STATE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="och" className="label">Channel</label>
          <select id="och" name="channel" defaultValue={f.channel ?? ""} className="input">
            <option value="">Retail and B2B</option>
            {Object.entries(CHANNEL_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="osrc" className="label">Source</label>
          <select id="osrc" name="source" defaultValue={f.source ?? ""} className="input">
            <option value="">All sources</option>
            {Object.entries(SOURCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="otag" className="label">Tag</label>
          <select id="otag" name="tag" defaultValue={f.tag ?? ""} className="input">
            <option value="">Any tag</option>
            {allTags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="osort" className="label">Sort</label>
          <select id="osort" name="sort" defaultValue={f.sort ?? ""} className="input">
            <option value="">Newest first</option>
            {Object.entries(SORT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="flex items-end gap-2">
          <button className="btn-primary flex-1">Apply</button>
          {hasFilters && <Link href={f.status ? `/admin/orders?status=${f.status}` : "/admin/orders"} className="btn-ghost">Clear</Link>}
        </div>
      </form>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        <Link href={href({ status: undefined })} className={chip(undefined)}>All <span className="tnum ml-1 opacity-75">{allCount}</span></Link>
        {Object.entries(ORDER_STATUS_LABEL).map(([k, l]) => (
          <Link key={k} href={href({ status: k })} className={chip(k)}>{l} <span className="tnum ml-1 opacity-75">{countOf[k] ?? 0}</span></Link>
        ))}
      </nav>

      {/* Bulk actions. Row checkboxes join this form through their form="bulk" attribute. */}
      <form id="bulk" className="flex flex-wrap items-center gap-2 text-sm" aria-label="Bulk actions for selected orders">
        <input type="hidden" name="back" value={back} />
        <span className="text-ink-soft">With selected:</span>
        {work && <button formAction={bulkMarkConfirmed} className="btn-ghost px-3 py-1.5">Mark Confirmed</button>}
        {work && <button formAction={bulkMarkPacked} className="btn-ghost px-3 py-1.5">Mark Packed</button>}
        <button formAction="/admin/print/order-sheet" formMethod="get" formTarget="_blank" className="btn-primary px-3 py-1.5" title="Choose what to print: every order detail, a table of orders, paper size and more. With nothing ticked, prints all orders in this list.">Print orders…</button>
        <button formAction="/admin/print/pick-list" formMethod="get" formTarget="_blank" className="btn-ghost px-3 py-1.5">Print pick list</button>
        <button formAction="/admin/print/packing-slip" formMethod="get" formTarget="_blank" className="btn-ghost px-3 py-1.5">Print packing slips</button>
        <button formAction="/admin/print/invoices" formMethod="get" formTarget="_blank" className="btn-ghost px-3 py-1.5">Print invoices (PDF)</button>
        <button formAction="/admin/print/label" formMethod="get" formTarget="_blank" className="btn-ghost px-3 py-1.5">Print labels</button>
        <button formAction="/admin/orders/eway-bulk" formMethod="get" className="btn-ghost px-3 py-1.5" title="One JSON file for the e-way bill portal's bulk upload">E-way bills (bulk file)</button>
        {work && allTags.length > 0 && (
          <span className="flex items-center gap-1">
            <label htmlFor="bulk-tag" className="sr-only">Tag to add</label>
            <select id="bulk-tag" name="bulkTagId" className="input !w-auto !py-1.5" defaultValue="">
              <option value="">Tag…</option>
              {allTags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button formAction={bulkAddTag} className="btn-ghost px-3 py-1.5">Add tag</button>
          </span>
        )}
      </form>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr>
              <th className="w-10 pl-4"><SelectAll form="bulk" /></th>
              {th("number", "Order", "px-2")}{th("date", "Date")}{th("customer", "Customer")}{th("items", "Items")}{th("payment", "Payment")}{th("source", "Source")}{th("status", "Status")}{th("total", "Total", "px-4 text-right")}<th className="row-actions pr-4">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {orders.map((o) => (
              <tr key={o.id} className="hover:bg-leaf-50">
                <td className="pl-4"><input type="checkbox" name="ids" value={o.id} form="bulk" aria-label={`Select order ${o.number}`} /></td>
                <td className="px-2 py-3">
                  <Link href={`/admin/orders/${o.id}`} className="font-semibold text-leaf-700 hover:underline">{o.number}</Link>
                  {o.express && <span className="pill ml-1 bg-amber-200 text-[11px] font-bold text-ink">Express</span>}
                  {o.channel === "B2B" && !o.tags.some((t) => t.tag.name === "B2B") && <span className="pill ml-1 bg-grain-100 text-grain-700">B2B</span>}
                  {o.priority > 0 && <span className="ml-1"><PriorityMark priority={o.priority} /></span>}
                  <TagPills tags={o.tags.map((t) => t.tag)} className="mt-1 flex max-w-[220px]" />
                </td>
                <td className="whitespace-nowrap">{o.createdAt.toLocaleDateString("en-IN", { dateStyle: "short" })}<span className="block text-xs text-ink-faint">{o.createdAt.toLocaleTimeString("en-IN", { timeStyle: "short" })}</span></td>
                <td>{o.shipName}<span className="block text-xs text-ink-faint">{o.shipCity}, {o.shipPincode}</span></td>
                <td className="min-w-[172px] py-2 pr-3"><ItemPhotos photos={o.items.map((i) => ({ name: i.productName, qty: i.qty, ...i.variant.product }))} /><span className="tnum mt-0.5 block text-xs text-ink-faint">{o.items.length} item{o.items.length === 1 ? "" : "s"}</span></td>
                <td>{o.paymentMethod === "COD" ? "COD" : o.paymentMethod === "ONLINE" ? "Online" : PAYMENT_METHOD_LABEL[o.paymentMethod] ?? o.paymentMethod}<span className="block text-xs text-ink-faint">{paymentStatusLabel(o.paymentStatus)}</span></td>
                <td className="text-xs">{SOURCE_LABEL[o.source] ?? o.source}</td>
                <td><span className="pill max-w-[120px] !whitespace-normal bg-leaf-100 leading-tight text-leaf-800">{ORDER_STATUS_LABEL[o.status]}</span></td>
                <td className="tnum px-4 text-right font-semibold">{rupees(o.totalPaise)}</td>
                <td className="row-actions pr-4"><div className="flex items-center justify-end gap-1.5">
                  <Link href={`/admin/orders/${o.id}`} className="btn-ghost h-8 whitespace-nowrap !px-3 text-xs" aria-label={`View ${o.number}`}>View</Link>
                  {/* A popover sits above the page, so the table's scroll box can't cut it off. */}
                  <button type="button" popoverTarget={`print-${o.id}`} className="btn-ghost h-8 whitespace-nowrap !px-3 text-xs" aria-label={`Print ${o.number}`}>Print</button>
                  <div id={`print-${o.id}`} popover="auto" className="card m-auto hidden w-64 [&:popover-open]:grid gap-1 p-3 text-left text-sm backdrop:bg-black/20">
                    <p className="px-3 pb-1 font-bold">Print {o.number}</p>
                    <Link href={`/admin/print/order-sheet?ids=${o.id}`} target="_blank" className="rounded-lg bg-leaf-50 px-3 py-2 font-semibold text-leaf-800 hover:bg-leaf-100">Full order sheet<span className="block text-xs font-normal text-ink-soft">All details, choose fields and paper</span></Link>
                    {!["PENDING_PAYMENT", "CANCELLED"].includes(o.status) && <Link href={`/invoice/${o.number}`} target="_blank" className="rounded-lg px-3 py-2 hover:bg-leaf-50">Invoice</Link>}
                    <Link href={`/admin/print/packing-slip?ids=${o.id}`} target="_blank" className="rounded-lg px-3 py-2 hover:bg-leaf-50">Packing slip</Link>
                    <Link href={`/admin/print/label?ids=${o.id}`} target="_blank" className="rounded-lg px-3 py-2 hover:bg-leaf-50">Shipping label</Link>
                    {(o.giftWrap || !!o.giftMessage || !!o.giftFrom) && <Link href={`/admin/print/gift-card?ids=${o.id}`} target="_blank" className="rounded-lg px-3 py-2 hover:bg-leaf-50">Gift message card</Link>}
                    <button type="button" popoverTarget={`print-${o.id}`} popoverTargetAction="hide" className="btn-ghost mt-1 px-3 py-1.5">Close</button>
                  </div>
                </div></td>
              </tr>
            ))}
            {orders.length === 0 && <tr><td colSpan={10} className="px-4 py-8 text-center text-ink-soft">No orders found.</td></tr>}
          </tbody>
        </table>
      </div>

      {total > 0 && (
        <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="tnum text-ink-soft">
            Showing {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, total)} of {total}
          </span>
          <div className="flex gap-2">
            {page > 1 ? <Link href={href({ page: page - 1 > 1 ? page - 1 : undefined })} className="btn-ghost px-3 py-1.5">← Previous</Link> : <span className="btn-ghost px-3 py-1.5 opacity-50" aria-disabled>← Previous</span>}
            <span className="tnum self-center px-2">Page {page} of {pages}</span>
            {page < pages ? <Link href={href({ page: page + 1 })} className="btn-ghost px-3 py-1.5">Next →</Link> : <span className="btn-ghost px-3 py-1.5 opacity-50" aria-disabled>Next →</span>}
          </div>
        </nav>
      )}
    </div>
  );
}
