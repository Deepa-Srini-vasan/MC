import Link from "next/link";
import { db } from "@/lib/core/db";
import { loadAccounts, loadEntries, fmtDay } from "@/lib/finance/books";
import { ENTRY_TYPE_LABEL, matchStatement } from "@/lib/finance/booksRules";
import { rupees } from "@/lib/core/money";
import { istDay } from "@/lib/finance/reports";
import { pageGuard } from "../../guard";
import { BooksNav } from "../BooksNav";
import { ActionForm } from "../../products/ActionForm";
import { deleteStatementLine, importStatement, rematchStatement, setStatementMatch } from "../../../booksActions";

export const metadata = { title: "Bank reconciliation" };

const amt = (p: number) => (p < 0 ? `− ${rupees(-p, { decimals: true })}` : `+ ${rupees(p, { decimals: true })}`);

/**
 * Upload the bank statement; each line is matched to an entry in the bank account's books (gateway
 * payouts, business payments, supplier payments, vouchers). Lines left over become vouchers in one click.
 */
export default async function Bank({ searchParams }: { searchParams: Promise<{ account?: string; show?: string }> }) {
  await pageGuard("books");
  const sp = await searchParams;
  const accounts = (await loadAccounts()).filter((a) => a.group === "Bank & cash" && a.isActive);
  const account = accounts.find((a) => a.id === sp.account) ?? accounts.find((a) => a.systemKey === "bank") ?? accounts[0];
  const show = sp.show === "all" ? "all" : sp.show === "matched" ? "matched" : "open";
  const lines = await db.bankStatementLine.findMany({ where: { accountId: account.id, ...(show === "open" ? { matchedKey: null } : show === "matched" ? { matchedKey: { not: null } } : {}) }, orderBy: { date: "desc" }, take: 300 });
  const counts = await Promise.all([db.bankStatementLine.count({ where: { accountId: account.id, matchedKey: null } }), db.bankStatementLine.count({ where: { accountId: account.id, matchedKey: { not: null } } })]);
  // Book entries on this account, to show matches and offer choices for open lines.
  const latest = lines.reduce((m, l) => (l.date > m ? l.date : m), new Date(0));
  const entries = lines.length ? await loadEntries(new Date(Math.max(+latest, Date.now()))) : [];
  const onAccount = entries.map((e) => ({ e, amount: e.lines.filter((l) => l.account === account.code).reduce((s, l) => s + l.debit - l.credit, 0) })).filter((x) => x.amount);
  const byKey = new Map(onAccount.map((x) => [x.e.key, x]));
  const taken = new Set((await db.bankStatementLine.findMany({ where: { accountId: account.id, matchedKey: { not: null } }, select: { matchedKey: true } })).map((l) => l.matchedKey!));
  // Possible entries per open line: same amount, within 10 days, not yet matched.
  const options = (l: { date: Date; amountPaise: number }) => onAccount.filter((x) => !taken.has(x.e.key) && x.amount === l.amountPaise && Math.abs(+x.e.date - +l.date) <= 10 * 86_400_000).slice(0, 5);
  const suggestions = matchStatement(lines.filter((l) => !l.matchedKey), onAccount.filter((x) => !taken.has(x.e.key)).map((x) => ({ key: x.e.key, date: x.e.date, amount: x.amount })), 10);
  const chip = (on: boolean) => `pill border px-3 py-1 ${on ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white hover:border-leaf-500"}`;
  const base = `/admin/books/bank?account=${account.id}`;
  return (
    <div className="grid gap-5">
      <BooksNav current="/admin/books/bank" title="Bank reconciliation" />
      <div className="flex flex-wrap items-end gap-4">
        {accounts.length > 1 && (
          <form className="flex items-end gap-2"><label className="grid gap-1 text-sm"><span className="text-xs text-ink-soft">Account</span>
            <select name="account" defaultValue={account.id} className="input py-1.5">{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><button className="btn-ghost py-1.5">Show</button></form>
        )}
        <ActionForm action={importStatement} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="accountId" value={account.id} />
          <label className="grid gap-1 text-sm"><span className="text-xs text-ink-soft">Bank statement (Excel .xlsx or CSV, up to 2 MB)</span><input type="file" name="file" accept=".xlsx,.csv,.txt" required className="text-sm" /></label>
          <button className="btn-primary py-1.5">Import</button>
        </ActionForm>
        <ActionForm action={rematchStatement}><input type="hidden" name="accountId" value={account.id} /><button className="btn-ghost py-1.5">Match again</button></ActionForm>
      </div>
      <p className="max-w-3xl text-xs text-ink-soft">Download the statement from net banking as Excel or CSV and upload it as it is. Lines already imported are skipped. Money in and out is matched to the books by amount and date (within 4 days); pick a match by hand or turn a line into a voucher (bank charges, interest, rent paid by transfer, COD remitted by the courier…).</p>
      <nav className="flex flex-wrap gap-2 text-sm" aria-label="Statement lines">
        <Link href={`${base}&show=open`} className={chip(show === "open")}>Not matched ({counts[0]})</Link>
        <Link href={`${base}&show=matched`} className={chip(show === "matched")}>Matched ({counts[1]})</Link>
        <Link href={`${base}&show=all`} className={chip(show === "all")}>All</Link>
      </nav>
      <div className="card divide-y divide-line">
        {lines.map((l) => {
          const m = l.matchedKey ? byKey.get(l.matchedKey) : null;
          const suggest = !l.matchedKey ? suggestions.get(l.id) : undefined;
          const day = istDay(l.date);
          const voucherHref = (type: string, extra: Record<string, string>) => `/admin/books/vouchers/new?${new URLSearchParams({ type, date: day, amount: (Math.abs(l.amountPaise) / 100).toFixed(2), narration: l.description.slice(0, 100).replace(/[^\w .,:/()-]/g, " "), ...(l.reference ? { reference: l.reference.replace(/[^\w .,:/()-]/g, " ") } : {}), line: l.id, back: base, ...extra })}`;
          return (
            <div key={l.id} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[110px_1fr_140px] sm:items-start">
              <span className="tnum text-ink-soft">{fmtDay(l.date)}</span>
              <div className="min-w-0">
                <p className="break-words">{l.description}{l.reference ? <span className="text-ink-soft"> · {l.reference}</span> : null}</p>
                {m ? (
                  <div className="text-xs text-leaf-800">✓ Matched: {m.e.href ? <Link href={m.e.href} className="underline">{ENTRY_TYPE_LABEL[m.e.type] ?? m.e.type} {m.e.number}</Link> : `${m.e.number}`} ({istDay(m.e.date)}) <form action={setStatementMatch} className="inline"><input type="hidden" name="id" value={l.id} /><input type="hidden" name="key" value="" /><button className="ml-2 underline">Unmatch</button></form></div>
                ) : l.matchedKey ? (
                  <div className="text-xs text-[#8a3b12]">Matched to an entry that no longer exists. <form action={setStatementMatch} className="inline"><input type="hidden" name="id" value={l.id} /><input type="hidden" name="key" value="" /><button className="underline">Clear</button></form></div>
                ) : (
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    {options(l).map((x) => (
                      <form key={x.e.key} action={setStatementMatch}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="key" value={x.e.key} />
                        <button className={`rounded-full border px-2.5 py-1 ${suggest === x.e.key ? "border-leaf-700 bg-leaf-50" : "border-line"}`}>Match {ENTRY_TYPE_LABEL[x.e.type] ?? x.e.type} {x.e.number} ({istDay(x.e.date)})</button></form>
                    ))}
                    <Link href={voucherHref(l.amountPaise < 0 ? "EXPENSE" : "RECEIPT", l.amountPaise < 0 ? {} : { toAccount: account.id })} className="underline">{l.amountPaise < 0 ? "Make an expense" : "Make a receipt"}</Link>
                    <Link href={voucherHref(l.amountPaise < 0 ? "PAYMENT" : "CONTRA", l.amountPaise < 0 ? { fromAccount: account.id } : { toAccount: account.id })} className="underline">{l.amountPaise < 0 ? "Other payment" : "Transfer in (contra, e.g. COD remitted)"}</Link>
                    <form action={deleteStatementLine}><input type="hidden" name="id" value={l.id} /><button className="text-ink-soft underline">Remove line</button></form>
                  </div>
                )}
              </div>
              <span className={`tnum text-right font-semibold ${l.amountPaise < 0 ? "text-red-700" : "text-leaf-800"}`}>{amt(l.amountPaise)}</span>
            </div>
          );
        })}
        {!lines.length && <p className="px-4 py-8 text-center text-ink-soft">{show === "open" ? (counts[1] ? "Everything imported is matched. 🎉" : "No statement imported yet.") : "Nothing here."}</p>}
      </div>
    </div>
  );
}
