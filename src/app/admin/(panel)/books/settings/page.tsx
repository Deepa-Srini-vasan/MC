import { db } from "@/lib/core/db";
import { getBooksSetting, stockValueFromBatches } from "@/lib/finance/books";
import { rupees } from "@/lib/core/money";
import { istDay } from "@/lib/finance/reports";
import { pageGuard } from "../../guard";
import { BooksNav } from "../BooksNav";
import { ActionForm } from "../../products/ActionForm";
import { deleteStockValue, saveBooksSetting, saveStockValue } from "../../../booksActions";

export const metadata = { title: "Accounts settings" };

export default async function BooksSettings() {
  const me = await pageGuard("books");
  const [s, values, live] = await Promise.all([getBooksSetting(), db.stockValue.findMany({ orderBy: { date: "desc" }, take: 60 }), stockValueFromBatches()]);
  const today = istDay(new Date());
  const isAdmin = me.role === "ADMIN";
  return (
    <div className="grid max-w-3xl gap-5">
      <BooksNav current="/admin/books/settings" title="Accounts settings" />
      <section className="card grid gap-3 p-5" aria-labelledby="dates-h">
        <h2 id="dates-h" className="font-bold">Start and lock dates</h2>
        <p className="text-sm text-ink-soft">The <b>start date</b> is the first day these books cover; everything before it is in your old Excel books and comes in as opening balances (Chart of accounts). The <b>lock date</b> closes a period after the accountant has finished it (for example after filing GST): vouchers on or before it can&apos;t be added, changed or cancelled.</p>
        <ActionForm action={saveBooksSetting} className="grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="bs-start">Books start on</label><input id="bs-start" type="date" name="startDate" defaultValue={s.startDay} required disabled={!isAdmin} className="input" /></div>
          <div><label className="label" htmlFor="bs-lock">Locked up to (optional)</label><input id="bs-lock" type="date" name="lockDate" defaultValue={s.lockDay ?? ""} max={today} disabled={!isAdmin} className="input" /></div>
          {isAdmin ? <button className="btn-primary justify-self-start">Save</button> : <p className="text-xs text-ink-soft sm:col-span-2">Only an admin can change these.</p>}
        </ActionForm>
      </section>

      <section className="card grid gap-3 p-5" aria-labelledby="stock-h">
        <h2 id="stock-h" className="font-bold">Closing stock</h2>
        <p className="text-sm text-ink-soft">Profit needs the value of unsold stock at the end of the period (cost, before GST). Record it at each month or year end. The opening stock on the start date is the opening balance of the &quot;Stock&quot; account.</p>
        <p className="text-sm">Stock on hand now at batch cost: <b>{rupees(live.value, { decimals: true })}</b>{live.missingUnits ? <span className="text-[#8a3b12]"> ({live.missingUnits} units have no cost set and are left out)</span> : null}</p>
        <ActionForm action={saveStockValue} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="date" value={today} /><input type="hidden" name="source" value="BATCHES" />
          <button className="btn-primary">Record today&apos;s stock from batch costs</button>
        </ActionForm>
        <ActionForm action={saveStockValue} reset className="grid gap-2 sm:grid-cols-[160px_160px_1fr_auto] sm:items-end">
          <div><label className="label" htmlFor="sv-date">Date</label><input id="sv-date" type="date" name="date" max={today} required className="input" /></div>
          <div><label className="label" htmlFor="sv-val">Value ₹</label><input id="sv-val" name="value" inputMode="decimal" required className="input tnum" /></div>
          <div><label className="label" htmlFor="sv-note">Note</label><input id="sv-note" name="note" maxLength={200} className="input" placeholder="E.g. physical count 31 March" /></div>
          <button className="btn-ghost">Save</button>
        </ActionForm>
        {values.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink-soft"><tr><th className="py-1.5">Date</th><th>Value</th><th>From</th><th></th></tr></thead>
            <tbody>
              {values.map((v) => (
                <tr key={v.id} className="border-t border-line">
                  <td className="py-1.5 tnum">{istDay(v.date)}</td><td className="tnum">{rupees(v.valuePaise, { decimals: true })}</td>
                  <td className="text-xs text-ink-soft">{v.source === "BATCHES" ? "Batch costs" : "Entered"}{v.note ? ` · ${v.note}` : ""}</td>
                  <td className="text-right"><form action={deleteStockValue}><input type="hidden" name="id" value={v.id} /><button className="text-xs text-red-700 underline">Remove</button></form></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
