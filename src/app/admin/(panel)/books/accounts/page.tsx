import Link from "next/link";
import { getBooksSetting, loadAccounts } from "@/lib/finance/books";
import { GROUPS, NATURE_LABEL, type Nature } from "@/lib/finance/booksRules";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../../guard";
import { BooksNav } from "../BooksNav";
import { ActionForm } from "../../products/ActionForm";
import { saveAccount } from "../../../booksActions";
import { DeleteButton } from "../../DeleteButton";
import { deleteLedgerAccount } from "../../../deleteActions";

export const metadata = { title: "Chart of accounts" };

const side = (p: number) => (p === 0 ? "—" : `${rupees(Math.abs(p), { decimals: true })} ${p > 0 ? "Dr" : "Cr"}`);

/** Accounts, their groups and opening balances (as at the books start). System accounts can be renamed but not removed. */
export default async function Accounts() {
  await pageGuard("books");
  const [accounts, s] = await Promise.all([loadAccounts(), getBooksSetting()]);
  const diff = accounts.find((a) => a.systemKey === "openingDiff")?.openingPaise ?? 0;
  const natures = Object.keys(GROUPS) as Nature[];
  return (
    <div className="grid gap-5">
      <BooksNav current="/admin/books/accounts" title="Chart of accounts" />
      <p className="max-w-3xl text-sm text-ink-soft">
        Opening balances are the figures from your old books (Excel) on the day these books start, <b>{s.startDay}</b>: bank and cash balances, what customers and suppliers owe, stock, loans and capital. Debit = assets you have; credit = what you owe and your capital.
        {s.lockDay && <> The books are locked up to {s.lockDay}, so opening balances can&apos;t change.</>}
      </p>
      {diff !== 0 && <p className="rounded-xl bg-[#ffe3d6] px-4 py-3 text-sm text-[#8a3b12]">The opening balances are off by <b>{side(-diff)}</b>; the difference is parked in &quot;Opening balance difference&quot; until they add up. Usually a capital or stock figure is missing.</p>}
      {natures.map((n) => (
        <section key={n} className="card overflow-x-auto" aria-labelledby={`h-${n}`}>
          <h2 id={`h-${n}`} className="bg-leaf-50 px-4 py-2.5 font-bold">{NATURE_LABEL[n]}</h2>
          <table className="w-full text-sm">
            <tbody>
              {accounts.filter((a) => a.nature === n).sort((a, b) => GROUPS[n].indexOf(a.group) - GROUPS[n].indexOf(b.group) || a.code.localeCompare(b.code)).map((a) => (
                <tr key={a.id} className={`border-t border-line align-top ${a.isActive ? "" : "text-ink-soft"}`}>
                  <td className="w-16 p-2.5 font-mono text-xs">{a.code}</td>
                  <td className="p-2.5">
                    <details>
                      <summary className="cursor-pointer"><b>{a.name}</b> <span className="text-xs text-ink-soft">· {a.group}{a.systemKey ? " · used automatically" : ""}{a.isActive ? "" : " · switched off"}</span></summary>
                      {a.systemKey === "openingDiff" ? <p className="mt-2 text-xs text-ink-soft">Worked out from the other opening balances.</p> : (
                        <ActionForm action={saveAccount} className="mt-3 grid max-w-2xl gap-2 sm:grid-cols-2">
                          <input type="hidden" name="id" value={a.id} />
                          <div className="sm:col-span-2"><label className="label" htmlFor={`n-${a.id}`}>Name</label><input id={`n-${a.id}`} name="name" defaultValue={a.name} required maxLength={80} className="input" /></div>
                          <div><label className="label" htmlFor={`o-${a.id}`}>Opening balance ₹</label><input id={`o-${a.id}`} name="opening" defaultValue={a.openingPaise ? (Math.abs(a.openingPaise) / 100).toFixed(2) : ""} inputMode="decimal" className="input tnum" disabled={!!s.lockDay} placeholder="0.00" /></div>
                          <div><label className="label" htmlFor={`s-${a.id}`}>Side</label><select id={`s-${a.id}`} name="openingSide" defaultValue={a.openingPaise < 0 || (a.openingPaise === 0 && n !== "ASSET" && n !== "EXPENSE") ? "CR" : "DR"} className="input" disabled={!!s.lockDay}><option value="DR">Debit (we have / are owed)</option><option value="CR">Credit (we owe / capital)</option></select></div>
                          {n === "EXPENSE" && <div><label className="label" htmlFor={`g-${a.id}`}>Usual GST rate</label><select id={`g-${a.id}`} name="gstRatePct" defaultValue={a.gstRatePct ?? ""} className="input"><option value="">—</option>{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</select></div>}
                          {!a.systemKey && <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={a.isActive} className="h-4 w-4 accent-leaf-700" /> In use</label>}
                          <div className="sm:col-span-2"><label className="label" htmlFor={`t-${a.id}`}>Notes</label><input id={`t-${a.id}`} name="notes" defaultValue={a.notes ?? ""} maxLength={300} className="input" placeholder={a.group === "Bank & cash" ? "E.g. bank name and last 4 digits" : ""} /></div>
                          <button className="btn-primary justify-self-start">Save</button>
                        </ActionForm>
                      )}
                      {!a.systemKey && <DeleteButton action={deleteLedgerAccount} id={a.id} label="Delete account" className="mt-3" confirm={`Delete the account “${a.name}”? This can't be undone.`} hint="Only an account with no entries and no opening balance can be deleted (admin only)." />}
                    </details>
                  </td>
                  <td className="whitespace-nowrap p-2.5 text-right tnum">{side(a.openingPaise)}</td>
                  <td className="p-2.5 text-right"><Link href={`/admin/books/reports/ledger?account=${a.code}`} className="text-xs underline">Ledger</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <section className="card grid gap-3 p-5" aria-labelledby="add-h">
        <h2 id="add-h" className="font-bold">Add an account</h2>
        <ActionForm action={saveAccount} reset className="grid max-w-2xl gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><label className="label" htmlFor="new-name">Name</label><input id="new-name" name="name" required maxLength={80} className="input" placeholder="E.g. HDFC current account, Vehicle fuel, Director loan" /></div>
          <div><label className="label" htmlFor="new-group">Type and group</label>
            <select id="new-group" name="groupKey" required className="input" defaultValue="">
              <option value="">Choose…</option>
              {natures.map((n) => <optgroup key={n} label={NATURE_LABEL[n]}>{GROUPS[n].filter((g) => g !== "Stock").map((g) => <option key={g} value={`${n}|${g}`}>{g}</option>)}</optgroup>)}
            </select></div>
          <div><label className="label" htmlFor="new-gst">Usual GST rate (expenses)</label><select id="new-gst" name="gstRatePct" className="input"><option value="">—</option>{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</select></div>
          <div><label className="label" htmlFor="new-open">Opening balance ₹</label><input id="new-open" name="opening" inputMode="decimal" className="input tnum" placeholder="0.00" disabled={!!s.lockDay} /></div>
          <div><label className="label" htmlFor="new-side">Side</label><select id="new-side" name="openingSide" className="input" disabled={!!s.lockDay}><option value="DR">Debit</option><option value="CR">Credit</option></select></div>
          <button className="btn-primary justify-self-start">Add account</button>
        </ActionForm>
      </section>
    </div>
  );
}
