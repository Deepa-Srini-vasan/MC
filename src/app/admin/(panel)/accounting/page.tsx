import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { creditNotesInRange, parseRange, PRESETS } from "@/lib/finance/reports";
import { CN_REASONS, CN_REASON_LABEL, creditableLeft, financialYear } from "@/lib/finance/creditNotes";
import { getStoreLegal } from "@/lib/content/storeContent";
import { LEDGERS } from "@/lib/finance/accountingExport";
import { pageGuard } from "../guard";
import { ActionForm } from "../orders/ActionForm";
import { issueManualCreditNote } from "../../accountingActions";

export const metadata = { title: "Credit notes & accounts" };

const r2 = (p: number) => rupees(p, { decimals: true });
const fmtDay = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const fmtDate = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

function Download({ href, title, desc }: { href: string; title: string; desc: string }) {
  return (
    <a href={href} className="flex items-start gap-3 rounded-xl border border-line p-4 hover:border-leaf-500 hover:bg-leaf-50">
      <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0 text-leaf-700" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" /></svg>
      <span><b className="block text-sm">{title}</b><span className="text-xs text-ink-soft">{desc}</span></span>
    </a>
  );
}

export default async function AccountingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await pageGuard("reports");
  const sp = await searchParams;
  const range = { ...parseRange(sp), channel: "ALL" as const };
  const reason = (CN_REASONS as readonly string[]).includes(sp.reason ?? "") ? sp.reason! : "";
  const notes = await creditNotesInRange(range, reason ? { reason } : {});
  const shown = notes.slice(0, 200);
  const total = notes.reduce((s, c) => s + c.totalPaise, 0);
  const tax = notes.reduce((s, c) => s + c.taxPaise, 0);
  const q = new URLSearchParams({ from: range.from, to: range.to }).toString();
  const canIssue = me.role === "ADMIN" || me.role === "MANAGER";
  const chip = (on: boolean) => `pill border px-3 py-1 ${on ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white hover:border-leaf-500"}`;

  // Manual credit note: look the order up first (?order=NFZ-…).
  const lookup = (sp.order ?? "").trim().toUpperCase();
  const order = canIssue && lookup ? await db.order.findUnique({ where: { number: lookup }, include: { items: true, creditNotes: { select: { number: true, totalPaise: true } } } }) : null;
  const left = order ? await creditableLeft(order.id) : 0;
  const gstin = (await getStoreLegal()).gstin;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Credit notes & accounts</h1>
          <p className="text-sm text-ink-soft">{fmtDay(range.from)} – {fmtDay(range.to)} · Indian time · financial year {financialYear(new Date())}</p>
        </div>
        <a href="#exports" className="btn-ghost">Accounting exports ↓</a>
      </div>

      {!gstin && (
        <p className="rounded-xl border border-grain-300 bg-grain-100 px-4 py-3 text-sm text-ink">
          The store’s GSTIN isn’t set, so credit notes print “[to be added]”. Add it in <a href="/admin/content#legal" className="underline">Store info & banner → Legal & bank details</a>.
        </p>
      )}

      <div className="card grid gap-3 p-4">
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => <Link key={p.key} href={`/admin/accounting?preset=${p.key}${reason ? `&reason=${reason}` : ""}`} className={chip(range.preset === p.key)}>{p.label}</Link>)}
        </div>
        <form className="flex flex-wrap items-end gap-3">
          <div><label htmlFor="from" className="label">From</label><input id="from" name="from" type="date" defaultValue={range.from} className="input py-1.5" /></div>
          <div><label htmlFor="to" className="label">To</label><input id="to" name="to" type="date" defaultValue={range.to} className="input py-1.5" /></div>
          <div>
            <label htmlFor="reason" className="label">Reason</label>
            <select id="reason" name="reason" defaultValue={reason} className="input py-1.5">
              <option value="">All reasons</option>
              {CN_REASONS.map((r) => <option key={r} value={r}>{CN_REASON_LABEL[r]}</option>)}
            </select>
          </div>
          <button className="btn-primary py-2">Apply</button>
        </form>
      </div>

      <section className="card overflow-hidden" aria-labelledby="cn-h">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div>
            <h2 id="cn-h" className="font-bold">Credit notes</h2>
            <p className="tnum text-xs text-ink-soft">{notes.length} issued · {r2(total)} incl. GST {r2(tax)}</p>
          </div>
          <a href={`/api/admin/accounting/credit-notes?${q}${reason ? `&reason=${reason}` : ""}`} className="btn-ghost text-sm">Download CSV</a>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs uppercase text-ink-soft">
              <tr><th className="px-5 py-2">Credit note</th><th>Date</th><th>Against invoice</th><th>Customer</th><th>Reason</th><th className="text-right">GST</th><th className="px-5 text-right">Total</th></tr>
            </thead>
            <tbody className="tnum divide-y divide-line">
              {shown.map((c) => (
                <tr key={c.id} className="align-top">
                  <td className="whitespace-nowrap px-5 py-2"><a href={`/invoice/credit-note/${c.id}`} target="_blank" className="font-mono text-leaf-700 underline">{c.number}</a></td>
                  <td className="whitespace-nowrap pr-3">{fmtDate(c.createdAt)}</td>
                  <td className="whitespace-nowrap pr-3"><Link href={`/admin/orders/${c.order.id}`} className="text-leaf-700 underline">{c.order.number}</Link><span className="block text-xs text-ink-faint">{fmtDate(c.order.createdAt)}</span></td>
                  <td className="font-sans">{c.order.business?.businessName ?? c.order.shipName}{c.order.gstin && <span className="block font-mono text-xs text-ink-faint">{c.order.gstin}</span>}</td>
                  <td className="font-sans">{CN_REASON_LABEL[c.reason] ?? c.reason}{c.note && <span className="block max-w-[16rem] truncate text-xs text-ink-faint" title={c.note}>{c.note}</span>}</td>
                  <td className="text-right">{r2(c.taxPaise)}</td>
                  <td className="px-5 text-right font-semibold">{r2(c.totalPaise)}</td>
                </tr>
              ))}
              {notes.length === 0 && <tr><td colSpan={7} className="px-5 py-8 text-center text-ink-soft">No credit notes in this period. They’re issued automatically when a refund is recorded on a paid order, a return is refunded, or a paid order is cancelled and refunded.</td></tr>}
            </tbody>
          </table>
        </div>
        {notes.length > shown.length && <p className="border-t border-line px-5 py-2 text-xs text-ink-soft">Showing the first {shown.length}. Download the CSV for all {notes.length}.</p>}
      </section>

      <section id="exports" className="card grid gap-4 p-5" aria-labelledby="exp-h">
        <div className="grid gap-1">
          <h2 id="exp-h" className="font-bold">Accounting exports</h2>
          <p className="text-sm text-ink-soft">For {fmtDay(range.from)} – {fmtDay(range.to)}: invoices dated in the period (including ones refunded later), credit notes issued in the period, and goods received against purchase orders (by supplier bill date). Have your accountant check the first import.</p>
        </div>
        <form action="/api/admin/accounting/tally" method="get" className="grid gap-3 rounded-xl border border-line p-4">
          <input type="hidden" name="from" value={range.from} />
          <input type="hidden" name="to" value={range.to} />
          <div>
            <b className="block text-sm">Tally Prime (XML)</b>
            <span className="text-xs text-ink-soft">Sales, credit note and purchase vouchers in accounting voucher mode. Import in Tally Prime: Import → Transactions (or Masters when ledger masters are included).</span>
          </div>
          <div className="flex flex-wrap items-end gap-4 text-sm">
            <div><label htmlFor="company" className="label">Tally company name (optional)</label><input id="company" name="company" className="input py-1.5" maxLength={100} placeholder="As named in Tally" /></div>
            <label className="flex items-center gap-2"><input type="checkbox" name="masters" value="1" /> Include ledger masters (first import)</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="receipts" value="1" /> Include receipt vouchers</label>
            <button className="btn-primary py-2">Download Tally XML</button>
          </div>
          <details className="text-xs text-ink-soft">
            <summary className="cursor-pointer font-semibold text-ink">Ledger names used</summary>
            <p className="mt-2">Create these ledgers in Tally (or tick “Include ledger masters”), or ask us to rename them in <code className="font-mono">src/lib/finance/accountingExport.ts</code> to match yours. Sales are booked at the taxable value after discounts, so there’s no discount ledger.</p>
            <ul className="mt-2 grid gap-0.5 sm:grid-cols-2">
              <li>Consumer sales party: <b>{LEDGERS.cashSales}</b> (business buyers: their business name)</li>
              <li>Sales: <b>{LEDGERS.sales(5)}</b>, <b>{LEDGERS.sales(12)}</b>, <b>{LEDGERS.sales(18)}</b>…</li>
              <li>Charges: <b>{LEDGERS.shipping(18)}</b>, <b>{LEDGERS.giftWrap(18)}</b></li>
              <li>Output tax: <b>{LEDGERS.outputCgst}</b>, <b>{LEDGERS.outputSgst}</b>, <b>{LEDGERS.outputIgst}</b></li>
              <li>Purchases: <b>{LEDGERS.purchase(5)}</b>… · <b>{LEDGERS.freightInward}</b> · supplier name as party</li>
              <li>Input tax: <b>{LEDGERS.inputCgst}</b>, <b>{LEDGERS.inputSgst}</b>, <b>{LEDGERS.inputIgst}</b></li>
              <li>Rounding: <b>{LEDGERS.roundOff}</b></li>
              <li>Receipts: <b>{LEDGERS.gatewayClearing}</b>, <b>{LEDGERS.bank}</b></li>
            </ul>
          </details>
        </form>
        <div className="grid gap-3 sm:grid-cols-2">
          <Download href={`/api/admin/accounting/sales-register?${q}`} title="Sales register (CSV)" desc="One row per invoice: customer, GSTIN, place of supply, taxable value, CGST/SGST/IGST, total, refunds and credit notes." />
          <Download href={`/api/admin/accounting/credit-notes?${q}`} title="Credit note register (CSV)" desc="One row per credit note with the original invoice, reason and tax split." />
          <Download href={`/api/admin/accounting/zoho-invoices?${q}`} title="Zoho Books · invoices (CSV)" desc="Zoho’s invoice import layout, one row per line. Verify the columns with your accountant." />
          <Download href={`/api/admin/accounting/zoho-credit-notes?${q}`} title="Zoho Books · credit notes (CSV)" desc="Zoho’s credit note import layout. Verify the columns with your accountant." />
          <Download href={`/api/admin/accounting/zoho-bills?${q}`} title="Zoho Books · bills (CSV)" desc="Supplier bills for goods received against purchase orders. Verify the columns with your accountant." />
          <Download href={`/admin/reports?${q}#downloads`} title="GSTR-1 files" desc="B2B, B2C large/small, credit notes (CDNR, CDNUR) and HSN summary are on the Reports page." />
        </div>
      </section>

      {canIssue && (
        <section className="card grid gap-4 p-5" aria-labelledby="issue-h">
          <div className="grid gap-1">
            <h2 id="issue-h" className="font-bold">Issue a credit note by hand</h2>
            <p className="text-sm text-ink-soft">For a price correction after the invoice (for example, an overcharge). Refunds, returns and cancellations get their credit notes automatically. This issues the GST document only: record any money you return on the order page.</p>
          </div>
          <form className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="from" value={range.from} />
            <input type="hidden" name="to" value={range.to} />
            <div><label htmlFor="cn-order" className="label">Order / invoice number</label><input id="cn-order" name="order" defaultValue={lookup} className="input py-1.5 font-mono uppercase" placeholder="NFZ-100001" required /></div>
            <button className="btn-ghost py-2">Find order</button>
          </form>
          {lookup && !order && <p className="text-sm text-red-700">No order {lookup}.</p>}
          {order && (
            <div className="grid gap-3 border-t border-line pt-4">
              <p className="text-sm">
                <Link href={`/admin/orders/${order.id}`} className="font-semibold text-leaf-700 underline">{order.number}</Link> · {order.shipName}{order.gstin ? ` · ${order.gstin}` : ""} · invoice {r2(order.totalPaise)}
                {order.creditNotes.length > 0 && <> · already credited {r2(order.creditNotes.reduce((s, c) => s + c.totalPaise, 0))} ({order.creditNotes.map((c) => c.number).join(", ")})</>}
                <br /><span className="tnum font-semibold">Left to credit: {r2(left)}</span>
              </p>
              {left <= 0 ? (
                <p className="text-sm text-ink-soft">Nothing can be credited on this order (no invoice yet, or it’s already credited in full).</p>
              ) : (
                <ActionForm action={issueManualCreditNote} submitLabel="Issue credit note" pendingLabel="Issuing…" className="grid max-w-2xl gap-3">
                  <input type="hidden" name="order" value={order.number} />
                  <fieldset className="grid gap-2">
                    <legend className="label">What to credit</legend>
                    <label className="flex items-start gap-2 text-sm"><input type="radio" name="mode" value="amount" defaultChecked className="mt-0.5" /> An amount, spread over the invoice lines in proportion</label>
                    <label className="flex items-start gap-2 text-sm"><input type="radio" name="mode" value="items" className="mt-0.5" /> Particular items (quantities below; the amount, if filled, lowers the credit to that)</label>
                  </fieldset>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[420px] text-sm">
                      <thead className="text-left text-xs uppercase text-ink-soft"><tr><th className="py-1">Item</th><th className="text-right">Ordered</th><th className="text-right">Credit qty</th></tr></thead>
                      <tbody className="divide-y divide-line">
                        {order.items.filter((i) => !i.isFreeGift).map((i) => (
                          <tr key={i.id}>
                            <td className="py-1.5">{i.productName}<span className="block text-xs text-ink-faint">{i.variantLabel} · {i.sku}</span></td>
                            <td className="tnum text-right">{i.qty}</td>
                            <td className="text-right"><label htmlFor={`q-${i.id}`} className="sr-only">Quantity of {i.productName} to credit</label><input id={`q-${i.id}`} name={`qty_${i.id}`} type="number" min={0} max={i.qty} step={1} className="input tnum ml-auto w-20 py-1" /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div><label htmlFor="cn-amt" className="label">Amount in ₹, GST included</label><input id="cn-amt" name="amount" inputMode="decimal" className="input tnum" placeholder={`up to ${(left / 100).toFixed(2)}`} /></div>
                    <div>
                      <label htmlFor="cn-reason" className="label">Reason</label>
                      <select id="cn-reason" name="reason" defaultValue="PRICE_ADJUSTMENT" className="input">{CN_REASONS.map((r) => <option key={r} value={r}>{CN_REASON_LABEL[r]}</option>)}</select>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="includeShipping" /> Include shipping / COD / gift wrap charges</label>
                  <div><label htmlFor="cn-note" className="label">Note (printed on the credit note)</label><input id="cn-note" name="note" className="input" maxLength={300} required minLength={5} placeholder="e.g. Overcharged on Ragi Malt, price corrected" /></div>
                </ActionForm>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
