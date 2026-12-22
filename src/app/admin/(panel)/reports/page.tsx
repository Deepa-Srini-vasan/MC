import Link from "next/link";
import { rupees } from "@/lib/core/money";
import { buildReport, creditNotesInRange, parseRange, PRESETS, salesByCampaign, salesByStaff } from "@/lib/finance/reports";
import { CN_REASON_LABEL } from "@/lib/finance/creditNotes";
import { B2B_PAYMENT_LABEL } from "@/lib/b2b/b2b";
import { pageGuard } from "../guard";
import { SalesChart } from "./SalesChart";
import { db } from "@/lib/core/db";
import { CANCEL_REASON_LABEL } from "@/lib/orders/orderSelfServiceRules";
import { siteUrl } from "@/lib/core/site";
import { UtmLinkBuilder } from "./UtmLinkBuilder";

/** Cancellations in the last 30 days (by when the order was cancelled), counted by reason and by who cancelled. */
async function cancellationReasons() {
  const since = new Date(Date.now() - 30 * 86400_000);
  const rows = await db.order.findMany({
    where: { events: { some: { status: "CANCELLED", createdAt: { gte: since } } } },
    select: { cancelReason: true, cancelledBy: true },
  });
  const by = new Map<string, { customer: number; staff: number; other: number }>();
  for (const r of rows) {
    const key = r.cancelReason ?? "NONE";
    const c = by.get(key) ?? { customer: 0, staff: 0, other: 0 };
    if (r.cancelledBy === "CUSTOMER") c.customer++;
    else if (r.cancelledBy === "STAFF") c.staff++;
    else c.other++;
    by.set(key, c);
  }
  return {
    total: rows.length,
    rows: [...by.entries()].map(([key, c]) => ({ key, ...c, total: c.customer + c.staff + c.other })).sort((a, b) => b.total - a.total),
  };
}

export const metadata = { title: "Reports" };

const PAY_LABEL: Record<string, string> = { ...B2B_PAYMENT_LABEL, ONLINE: "Online (UPI, card, net banking)", COD: "Cash on delivery" };
const ordersText = (n: number) => `${n} order${n === 1 ? "" : "s"}`;
const fmtDay = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

function Delta({ now, before }: { now: number; before: number }) {
  if (before === 0) return <span className="text-xs text-ink-faint">{now ? "No sales in previous period" : "—"}</span>;
  const pct = Math.round(((now - before) / before) * 100);
  const up = pct >= 0;
  return (
    <span className={`text-xs font-semibold ${up ? "text-leaf-700" : "text-red-700"}`}>
      {up ? "▲" : "▼"} {Math.abs(pct)}% <span className="font-normal text-ink-faint">vs previous period</span>
    </span>
  );
}

/** Horizontal bars for a short ranked list (single hue; values in text). */
function BarList({ rows }: { rows: { label: string; sub?: string; value: number }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  if (!rows.length) return <p className="text-sm text-ink-soft">No sales in this period.</p>;
  return (
    <ul className="grid gap-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid gap-1">
          <div className="flex justify-between gap-3 text-sm"><span className="min-w-0 truncate">{r.label}{r.sub && <span className="text-ink-faint"> · {r.sub}</span>}</span><span className="tnum shrink-0 font-semibold">{rupees(r.value)}</span></div>
          <div className="h-2 rounded-full bg-leaf-50"><div className="h-full rounded-full bg-leaf-600" style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await pageGuard("reports");
  const sp = await searchParams;
  const range = parseRange(sp);
  const [rep, creditNotes, cancels, campaigns, staffSales] = await Promise.all([buildReport(range), creditNotesInRange(range), cancellationReasons(), salesByCampaign(range), salesByStaff(range)]);
  const campTotal = campaigns.reduce((t, g) => ({ orders: t.orders + g.orders, revenue: t.revenue + g.revenue }), { orders: 0, revenue: 0 });
  const cnTotal = creditNotes.reduce((s, c) => s + c.totalPaise, 0);
  const cnTax = creditNotes.reduce((s, c) => s + c.taxPaise, 0);
  const q = new URLSearchParams({ from: range.from, to: range.to, channel: range.channel }).toString();
  const c = rep.current, p = rep.previous;
  const chip = (active: boolean) => `pill border px-3 py-1 ${active ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white hover:border-leaf-500"}`;

  const tiles = [
    { label: "Sales (incl. GST)", value: rupees(c.sales), delta: <Delta now={c.sales} before={p.sales} /> },
    { label: "Orders", value: String(c.orders), delta: <Delta now={c.orders} before={p.orders} /> },
    { label: "Average order value", value: rupees(c.aov), delta: <Delta now={c.aov} before={p.aov} /> },
    { label: "GST collected", value: rupees(c.gst, { decimals: true }), delta: <span className="text-xs text-ink-faint">Included in sales</span> },
    { label: "Discounts & points", value: rupees(c.discounts), delta: <span className="text-xs text-ink-faint">Offers, coupons, referrals, subscriptions, points</span> },
    { label: "New customers", value: String(c.newCustomers), delta: <span className="text-xs text-ink-faint">{c.refundCount ? `${c.refundCount} refund${c.refundCount > 1 ? "s" : ""} · ${rupees(c.refunds)}` : "No refunds"}</span> },
  ];

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Reports</h1>
          <p className="text-sm text-ink-soft">{fmtDay(range.from)} – {fmtDay(range.to)} · {range.channel === "ALL" ? "All sales" : range.channel === "B2B" ? "Business (B2B) only" : "Retail only"} · Indian time</p>
        </div>
        <a href="#downloads" className="btn-ghost">Downloads & GST files ↓</a>
      </div>

      {/* Filters: one row above the charts */}
      <div className="card grid gap-3 p-4">
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((pr) => (
            <Link key={pr.key} href={`/admin/reports?preset=${pr.key}&channel=${range.channel}`} className={chip(range.preset === pr.key)}>{pr.label}</Link>
          ))}
        </div>
        <form className="flex flex-wrap items-end gap-3">
          <div><label htmlFor="from" className="label">From</label><input id="from" name="from" type="date" defaultValue={range.from} className="input py-1.5" /></div>
          <div><label htmlFor="to" className="label">To</label><input id="to" name="to" type="date" defaultValue={range.to} className="input py-1.5" /></div>
          <div><label htmlFor="channel" className="label">Sales channel</label>
            <select id="channel" name="channel" defaultValue={range.channel} className="input py-1.5">
              <option value="ALL">All</option><option value="RETAIL">Retail</option><option value="B2B">Business (B2B)</option>
            </select></div>
          <button className="btn-primary py-2">Apply</button>
        </form>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-tour="reports-kpis">
        {tiles.map((t) => (
          <div key={t.label} className="card grid gap-1 p-5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{t.label}</span>
            <span className="tnum text-2xl font-bold">{t.value}</span>
            {t.delta}
          </div>
        ))}
      </div>

      <section className="card p-5">
        <SalesChart buckets={rep.buckets} weekly={rep.bucketDays === 7} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card grid content-start gap-4 p-5">
          <h2 className="font-bold">Sales by category</h2>
          <BarList rows={rep.categories.map((x) => ({ label: x.name, sub: `${x.units} unit${x.units === 1 ? "" : "s"}`, value: x.revenue }))} />
        </section>
        <section className="card grid content-start gap-4 p-5">
          <h2 className="font-bold">Sales by payment method</h2>
          <BarList rows={rep.payments.map((x) => ({ label: PAY_LABEL[x.key] ?? x.key, sub: ordersText(x.orders), value: x.sales }))} />
          {range.channel === "ALL" && (
            <>
              <h2 className="mt-2 font-bold">Retail vs business</h2>
              <BarList rows={rep.channels.map((x) => ({ label: x.key === "B2B" ? "Business (B2B)" : "Retail", sub: ordersText(x.orders), value: x.sales }))} />
            </>
          )}
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card overflow-hidden">
          <h2 className="border-b border-line px-5 py-3 font-bold">Top products</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm">
              <thead className="text-left text-xs uppercase text-ink-soft"><tr><th className="px-5 py-2">Product</th><th className="text-right">Units</th><th className="px-5 text-right">Revenue</th></tr></thead>
              <tbody className="tnum divide-y divide-line">
                {rep.products.slice(0, 10).map((x) => (
                  <tr key={x.sku}><td className="px-5 py-2 font-sans">{x.name}<span className="block text-xs text-ink-faint">{x.variant} · {x.sku}</span></td><td className="text-right">{x.units}</td><td className="px-5 text-right">{rupees(x.revenue)}</td></tr>
                ))}
                {rep.products.length === 0 && <tr><td colSpan={3} className="px-5 py-6 text-center text-ink-soft">No sales in this period.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card overflow-hidden">
          <h2 className="border-b border-line px-5 py-3 font-bold">Top customers</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm">
              <thead className="text-left text-xs uppercase text-ink-soft"><tr><th className="px-5 py-2">Customer</th><th className="text-right">Orders</th><th className="px-5 text-right">Spent</th></tr></thead>
              <tbody className="tnum divide-y divide-line">
                {rep.customers.map((x) => (
                  <tr key={x.name + x.detail}><td className="px-5 py-2 font-sans">{x.name}<span className="block text-xs text-ink-faint">{x.detail}</span></td><td className="text-right">{x.orders}</td><td className="px-5 text-right">{rupees(x.sales)}</td></tr>
                ))}
                {rep.customers.length === 0 && <tr><td colSpan={3} className="px-5 py-6 text-center text-ink-soft">No sales in this period.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card grid content-start gap-4 p-5">
        <h2 className="font-bold">Sales by state (top 10)</h2>
        <BarList rows={rep.states.map((x) => ({ label: x.key, sub: ordersText(x.orders), value: x.sales }))} />
      </section>

      <section className="card grid content-start gap-0 overflow-hidden" aria-labelledby="campaign-h">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <h2 id="campaign-h" className="font-bold">Sales by campaign</h2>
          <a href={`/api/admin/reports/campaigns?${q}`} className="text-sm text-leaf-700 underline">Download CSV</a>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs uppercase text-ink-soft">
              <tr><th className="px-5 py-2">Source / medium / campaign</th><th className="text-right">Orders</th><th className="text-right">Revenue</th><th className="px-5 text-right">Avg order</th></tr>
            </thead>
            <tbody className="tnum divide-y divide-line">
              {campaigns.map((g) => (
                <tr key={`${g.kind}|${g.source}|${g.medium}|${g.campaign}`}>
                  <td className="px-5 py-2 font-sans">
                    {g.kind === "utm" ? (
                      <><b>{g.source ?? "–"}</b><span className="text-ink-soft"> / {g.medium ?? "–"} / {g.campaign ?? "–"}</span></>
                    ) : (
                      <span className="text-ink-soft">{g.kind === "staff" ? "Entered by staff (phone / WhatsApp / store)" : "No campaign (direct, or not tracked)"}</span>
                    )}
                  </td>
                  <td className="text-right">{g.orders}</td>
                  <td className="text-right">{rupees(g.revenue)}</td>
                  <td className="px-5 text-right">{rupees(g.aov)}</td>
                </tr>
              ))}
              {campaigns.length === 0 && <tr><td colSpan={4} className="px-5 py-6 text-center text-ink-soft">No orders in this period.</td></tr>}
            </tbody>
            {campaigns.length > 0 && (
              <tfoot className="border-t border-line font-semibold">
                <tr><td className="px-5 py-2 font-sans">Total</td><td className="text-right">{campTotal.orders}</td><td className="text-right">{rupees(campTotal.revenue)}</td><td className="px-5 text-right">{rupees(campTotal.orders ? Math.round(campTotal.revenue / campTotal.orders) : 0)}</td></tr>
              </tfoot>
            )}
          </table>
        </div>
        <div className="grid gap-3 border-t border-line p-5">
          <p className="max-w-[120ch] text-xs text-ink-faint">Orders placed in this period except cancelled and unpaid online orders.{campTotal.orders !== c.orders && <> This is {campTotal.orders} orders while the Orders figure at the top is {c.orders}: the top figure counts confirmed sales only, so it leaves out orders still waiting for confirmation and those already returned or refunded.</>} Each order is credited to the last campaign link or other website the customer came from in the 30 days before ordering. Ad click and referring-site details are only kept for customers who accepted analytics cookies.</p>
          <UtmLinkBuilder siteUrl={siteUrl()} />
        </div>
      </section>

      <section className="card overflow-hidden" aria-labelledby="staff-sales-h">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <h2 id="staff-sales-h" className="font-bold">Sales by staff member</h2>
          <a href={`/api/admin/reports/staff?${q}`} className="text-sm text-leaf-700 underline">Download CSV</a>
        </div>
        {staffSales.length === 0 ? <p className="p-5 text-sm text-ink-soft">No staff-entered orders, quotes turned into orders or COD confirmations in this period.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs uppercase text-ink-soft">
                <tr><th className="px-5 py-2">Staff member</th><th className="text-right">Orders</th><th className="text-right">Revenue</th><th className="text-right">Avg order</th><th className="text-right">Cancelled</th><th className="px-5 text-right">COD confirmed</th></tr>
              </thead>
              <tbody className="tnum divide-y divide-line">
                {staffSales.map((g) => (
                  <tr key={g.phone}>
                    <td className="px-5 py-2 font-sans">{g.name ?? g.phone}<span className="block text-xs text-ink-faint">{g.name ? `${g.phone} · ` : ""}{g.entered} entered by hand · {g.quotes} from quotes</span></td>
                    <td className="text-right">{g.orders}</td>
                    <td className="text-right">{rupees(g.revenue)}</td>
                    <td className="text-right">{rupees(g.aov)}</td>
                    <td className="text-right">{g.cancelled}</td>
                    <td className="px-5 text-right">{g.codConfirmed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="max-w-[120ch] border-t border-line px-5 py-3 text-xs text-ink-faint">Orders a staff member entered (phone, WhatsApp, store) or business orders from a quote they sent, placed in this period; revenue leaves out cancelled orders. COD confirmed counts cash-on-delivery orders they confirmed in this period (customers’ own “YES” replies are not counted).</p>
      </section>

      <section className="card overflow-x-auto" aria-labelledby="cancel-reasons-h">
        <h2 id="cancel-reasons-h" className="border-b border-line px-5 py-3 font-bold">Cancellation reasons <span className="font-normal text-ink-faint">(last 30 days, {ordersText(cancels.total)})</span></h2>
        {cancels.total === 0 ? <p className="p-5 text-sm text-ink-soft">No cancelled orders in the last 30 days.</p> : (
          <table className="w-full min-w-[420px] text-sm">
            <thead className="text-left text-xs uppercase text-ink-soft">
              <tr><th className="px-5 py-2">Reason</th><th className="text-right">By customer</th><th className="text-right">By staff</th><th className="text-right">Automatic / not recorded</th><th className="px-5 text-right">Total</th></tr>
            </thead>
            <tbody className="tnum divide-y divide-line">
              {cancels.rows.map((r) => (
                <tr key={r.key}>
                  <td className="px-5 py-2">{r.key === "NONE" ? <span className="text-ink-soft">No reason given</span> : CANCEL_REASON_LABEL[r.key] ?? r.key}</td>
                  <td className="text-right">{r.customer}</td>
                  <td className="text-right">{r.staff}</td>
                  <td className="text-right">{r.other}</td>
                  <td className="px-5 text-right font-semibold">{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section id="downloads" className="card grid gap-4 p-5" data-tour="reports-downloads">
        <div className="grid gap-1">
          <h2 className="font-bold">Downloads</h2>
          <p className="text-sm text-ink-soft">CSV files for {fmtDay(range.from)} – {fmtDay(range.to)}{range.channel !== "ALL" ? ` (${range.channel === "B2B" ? "business" : "retail"} only)` : ""}. They open in Excel or Google Sheets.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            { kind: "orders", t: "Orders", d: "One row per order: customer, state, payment, discounts, GST and total." },
            { kind: "items", t: "Order lines", d: "One row per product line with HSN, rate, taxable value and GST split." },
            { kind: "gstr1-b2b", t: "GSTR-1 · B2B invoices", d: "Invoices to buyers with a GSTIN, by rate (table 4A)." },
            { kind: "gstr1-b2cl", t: "GSTR-1 · B2C (large)", d: "Other-state invoices to consumers above ₹1 lakh, by rate (table 5)." },
            { kind: "gstr1-b2cs", t: "GSTR-1 · B2C (small)", d: "Sales to consumers by place of supply and rate, less credit notes on them (table 7)." },
            { kind: "gstr1-cdnr", t: "GSTR-1 · Credit notes (registered)", d: "Credit notes to buyers with a GSTIN, by rate (table 9B, CDNR)." },
            { kind: "gstr1-cdnur", t: "GSTR-1 · Credit notes (unregistered)", d: "Credit notes against B2C large invoices (table 9B, CDNUR)." },
            { kind: "gstr1-hsn", t: "GSTR-1 · HSN summary", d: "Quantity, taxable value and tax by HSN/SAC and rate, net of credit notes (table 12)." },
            { kind: "gst-summary", t: "GST summary by rate", d: "Taxable value, CGST, SGST and IGST totals by rate, for your accountant." },
            { kind: "stock", t: "Stock valuation (today)", d: "Units on hand per batch with expiry, valued at cost (where entered), selling price and MRP." },
            { kind: "expiry", t: "Expiry report (next 90 days)", d: "Batches expiring soon or expired, with days left, units, value at cost and selling price, and any clearance offer." },
            { kind: "customers", t: "Customers", d: "Everyone who bought in this period, with orders and amount spent." },
            { kind: "campaigns", t: "Sales by campaign", d: "Orders, revenue and average order by utm source, medium and campaign." },
            { kind: "staff", t: "Sales by staff member", d: "Orders, revenue, cancellations and COD confirmations per staff member." },
          ].map((f) => (
            <a key={f.kind} href={`/api/admin/reports/${f.kind}?${q}`} className="flex items-start gap-3 rounded-xl border border-line p-4 hover:border-leaf-500 hover:bg-leaf-50">
              <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0 text-leaf-700" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" /></svg>
              <span><b className="block text-sm">{f.t}</b><span className="text-xs text-ink-soft">{f.d}</span></span>
            </a>
          ))}
        </div>
        <div className="rounded-xl border border-line bg-leaf-50/50 p-4 text-sm">
          {creditNotes.length === 0 ? (
            <p>No GST credit notes were issued in this period.</p>
          ) : (
            <>
              <p className="font-semibold">{creditNotes.length} credit note{creditNotes.length === 1 ? "" : "s"} issued in this period · {rupees(cnTotal, { decimals: true })} (GST {rupees(cnTax, { decimals: true })})</p>
              <ul className="mt-2 grid gap-1 text-xs">
                {creditNotes.slice(0, 12).map((c) => (
                  <li key={c.id} className="tnum flex flex-wrap gap-x-2">
                    <a href={`/invoice/credit-note/${c.id}`} target="_blank" className="font-mono text-leaf-700 underline">{c.number}</a>
                    <span>against {c.order.number}</span>
                    <span className="text-ink-soft">{CN_REASON_LABEL[c.reason] ?? c.reason} · {c.order.gstin ? "registered buyer" : "consumer"} · {rupees(c.totalPaise, { decimals: true })}</span>
                  </li>
                ))}
              </ul>
              {creditNotes.length > 12 && <p className="mt-1 text-xs text-ink-soft">and {creditNotes.length - 12} more.</p>}
            </>
          )}
          <p className="mt-2 text-xs text-ink-soft"><Link href={`/admin/accounting?from=${range.from}&to=${range.to}`} className="text-leaf-700 underline">All credit notes and accounting exports</Link></p>
        </div>
        <p className="max-w-[120ch] text-xs text-ink-faint">GSTR-1 files follow the column layout of the GST offline tool. Each invoice stays in the month it was issued (even if refunded later); credit notes reduce the month they were issued in: CDNR for registered buyers, CDNUR for B2C large, and netted into B2C small and the HSN summary. The GST summary shows them as negative rows. The sales tiles above still leave out refunded and cancelled orders. Have your accountant check the files before filing.</p>
      </section>
    </div>
  );
}
