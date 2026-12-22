import Link from "next/link";
import { db } from "@/lib/core/db";
import { dayEnd, dayStart, getBooksSetting, loadAccounts, loadEntries, stockFor, sysCodes } from "@/lib/finance/books";
import { balances, gstSummary, partyBalances, profitAndLoss } from "@/lib/finance/booksRules";
import { rupees } from "@/lib/core/money";
import { istDay } from "@/lib/finance/reports";
import { fyOf } from "@/lib/finance/booksReports";
import { pageGuard } from "../guard";
import { BooksNav } from "./BooksNav";

export const metadata = { title: "Accounts" };

const r = (p: number) => rupees(p, { decimals: true });

function Tile({ label, value, href, hint, tone }: { label: string; value: string; href?: string; hint?: string; tone?: "good" | "warn" }) {
  const body = (
    <>
      <p className="text-xs font-semibold text-ink-soft">{label}</p>
      <p className={`tnum mt-1 text-2xl font-bold ${tone === "warn" ? "text-[#8a3b12]" : tone === "good" ? "text-leaf-800" : ""}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-soft">{hint}</p>}
    </>
  );
  return href ? <Link href={href} className="card block p-4 hover:border-leaf-500">{body}</Link> : <div className="card p-4">{body}</div>;
}

/** Accounts at a glance: money in bank and cash, who owes whom, GST to pay this month, profit this month and this year. */
export default async function BooksHome() {
  await pageGuard("books");
  const today = istDay(new Date());
  const [accounts, s, codes] = await Promise.all([loadAccounts(), getBooksSetting(), sysCodes()]);
  const end = dayEnd(today);
  const entries = await loadEntries(end);
  const all = balances(accounts, entries, dayStart(s.startDay), end);
  const month = `${today.slice(0, 7)}-01` < s.startDay ? s.startDay : `${today.slice(0, 7)}-01`;
  const fy = fyOf(today), fyFrom = fy.from < s.startDay ? s.startDay : fy.from;
  const monthBal = balances(accounts, entries, dayStart(month), end);
  const [mStock, yStock] = await Promise.all([stockFor(dayStart(month), end), stockFor(dayStart(fyFrom), end)]);
  const plMonth = profitAndLoss(accounts, monthBal, mStock);
  const plYear = profitAndLoss(accounts, balances(accounts, entries, dayStart(fyFrom), end), yStock);
  const gst = gstSummary(monthBal, codes);
  const sumGroup = (g: string) => accounts.filter((a) => a.group === g).reduce((t, a) => t + (all.get(a.code)?.closing ?? 0), 0);
  const recv = [codes.businessCustomers].flatMap((c) => partyBalances(c, entries, end)).filter((x) => x.balance > 0);
  const pay = partyBalances(codes.suppliers, entries, end).filter((x) => x.balance < 0);
  const bankCash = accounts.filter((a) => a.group === "Bank & cash" && a.isActive);
  const diff = accounts.find((a) => a.systemKey === "openingDiff")?.openingPaise ?? 0;
  const [openLines, vouchers, stockCount] = await Promise.all([
    db.bankStatementLine.count({ where: { matchedKey: null } }),
    db.voucher.findMany({ where: { cancelledAt: null }, orderBy: { createdAt: "desc" }, take: 6, include: { lines: { select: { debitPaise: true } } } }),
    db.stockValue.count(),
  ]);
  const opening = accounts.some((a) => a.openingPaise !== 0);
  return (
    <div className="grid gap-5">
      <BooksNav current="/admin/books" title="Accounts">
        <Link href="/admin/books/vouchers/new?type=EXPENSE" className="btn-primary py-1.5">Add expense</Link>
      </BooksNav>
      {!opening && (
        <p className="rounded-xl bg-grain-50 px-4 py-3 text-sm"><b>Getting started:</b> the books start on {s.startDay}. Enter the closing figures from your old Excel books on that day (bank balance, cash, stock, what suppliers and businesses owe, capital) in <Link href="/admin/books/accounts" className="underline">Chart of accounts</Link>. Sales and payments since then are already in the books.</p>
      )}
      {diff !== 0 && <p className="rounded-xl bg-[#ffe3d6] px-4 py-3 text-sm text-[#8a3b12]">Opening balances don&apos;t add up (off by {r(Math.abs(diff))}). <Link href="/admin/books/accounts" className="underline">Check them</Link>.</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {bankCash.map((a) => <Tile key={a.code} label={a.name} value={r(all.get(a.code)?.closing ?? 0)} href={`/admin/books/reports/ledger?account=${a.code}`} />)}
        <Tile label="Payouts on the way (gateway + COD)" value={r(sumGroup("Money on the way"))} hint="Collected, not yet in the bank" href={`/admin/books/reports/ledger?account=${codes.gatewayClearing}`} />
        <Tile label="Businesses owe us" value={r(recv.reduce((t, x) => t + x.balance, 0))} hint={`${recv.length} business${recv.length === 1 ? "" : "es"}`} href="/admin/books/reports/parties" />
        <Tile label="We owe suppliers" value={r(0 - pay.reduce((t, x) => t + x.balance, 0) || 0)} hint={`${pay.length} supplier${pay.length === 1 ? "" : "s"}`} href="/admin/books/reports/parties" />
        <Tile label="GST payable this month (so far)" value={r(gst.net)} hint={`Output ${r(gst.output)} − input credit ${r(gst.input)}`} href="/admin/books/reports/gst" tone={gst.net > 0 ? "warn" : undefined} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Sales this month" value={r(plMonth.totalSales)} href={`/admin/books/reports/profit-loss?from=${month}&to=${today}`} />
        <Tile label="Expenses this month" value={r(plMonth.totalIndirect + plMonth.direct.reduce((t, x) => t + x.amount, 0))} href="/admin/books/vouchers?type=EXPENSE" />
        <Tile label={`${plMonth.netProfit >= 0 ? "Profit" : "Loss"} this month`} value={r(Math.abs(plMonth.netProfit))} tone={plMonth.netProfit >= 0 ? "good" : "warn"} href={`/admin/books/reports/profit-loss?from=${month}&to=${today}`} hint={stockCount ? undefined : "Closing stock not recorded yet"} />
        <Tile label={`${plYear.netProfit >= 0 ? "Profit" : "Loss"} ${fy.label} so far`} value={r(Math.abs(plYear.netProfit))} tone={plYear.netProfit >= 0 ? "good" : "warn"} href={`/admin/books/reports/profit-loss?from=${fyFrom}&to=${today}`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-4" aria-labelledby="todo-h">
          <h2 id="todo-h" className="font-bold">To do</h2>
          <ul className="mt-2 grid gap-1.5 text-sm">
            <li>{openLines ? <Link href="/admin/books/bank" className="underline">{openLines} bank statement line{openLines === 1 ? "" : "s"} not matched</Link> : <>Bank: <Link href="/admin/books/bank" className="underline">import this month&apos;s statement</Link></>}</li>
            {!stockCount && <li><Link href="/admin/books/settings" className="underline">Record closing stock</Link> (needed for a true profit figure)</li>}
            <li><Link href="/admin/books/reports/gst" className="underline">GST payable by month</Link> · <Link href="/admin/reports" className="underline">GSTR-1 files</Link></li>
            <li>{s.lockDay ? `Books locked up to ${s.lockDay}` : <Link href="/admin/books/settings" className="underline">Lock a finished month</Link>}</li>
          </ul>
        </section>
        <section className="card p-4" aria-labelledby="recent-h">
          <div className="flex items-center justify-between"><h2 id="recent-h" className="font-bold">Recent vouchers</h2><Link href="/admin/books/vouchers" className="text-sm underline">All</Link></div>
          <ul className="mt-2 divide-y divide-line text-sm">
            {vouchers.map((v) => (
              <li key={v.id} className="flex justify-between gap-3 py-1.5"><Link href={`/admin/books/vouchers/${v.id}`} className="min-w-0 truncate"><span className="font-mono text-xs">{v.number}</span> {v.narration}</Link><span className="tnum">{r(v.lines.reduce((t, l) => t + l.debitPaise, 0))}</span></li>
            ))}
            {!vouchers.length && <li className="py-2 text-ink-soft">None yet.</li>}
          </ul>
        </section>
      </div>
      <p className="max-w-[120ch] text-xs text-ink-soft">Automatic: sales invoices, credit notes, online payments, Razorpay payouts and fees, COD collections, business payments, wallet and gift cards, received purchase orders and supplier payments. Enter by hand: expenses, salaries, rent, loans, owner&apos;s money in/out, GST paid, COD remitted by couriers.</p>
    </div>
  );
}
