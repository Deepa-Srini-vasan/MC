import Link from "next/link";
import { notFound } from "next/navigation";
import { pageGuard } from "../../../guard";
import { BooksNav } from "../../BooksNav";
import { PeriodForm } from "../../PeriodForm";
import { ReportTable } from "../../ReportTable";
import { REPORTS, buildReport, isReportKind, periodFrom } from "@/lib/finance/booksReports";
import { loadAccounts } from "@/lib/finance/books";

export const metadata = { title: "Accounts reports" };

export default async function BooksReport({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await pageGuard("books");
  const { kind } = await params;
  if (!isReportKind(kind)) notFound();
  const sp = await searchParams;
  const [t, p, accounts] = await Promise.all([buildReport(kind, sp), periodFrom(sp), kind === "ledger" ? loadAccounts() : Promise.resolve([])]);
  const asOn = kind === "balance-sheet" || kind === "parties";
  const extra: Record<string, string> = {};
  if (kind === "ledger") { if (sp.account) extra.account = sp.account; if (sp.party) extra.party = sp.party; }
  const qs = new URLSearchParams({ ...extra, from: p.from, to: p.to }).toString();
  return (
    <div className="grid gap-5">
      <BooksNav current="/admin/books/reports/profit-loss" title="Accounts reports">
        <a href={`/admin/books/export/${kind}?${qs}`} className="btn-primary py-1.5">Download Excel</a>
      </BooksNav>
      <nav aria-label="Reports" className="flex flex-wrap gap-2">
        {Object.entries(REPORTS).map(([k, label]) => (
          <Link key={k} href={`/admin/books/reports/${k}?from=${p.from}&to=${p.to}`} aria-current={k === kind ? "page" : undefined}
            className={`pill border px-3 py-1 ${k === kind ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white hover:border-leaf-500"}`}>{label}</Link>
        ))}
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-xl font-bold">{t.title}</h2><p className="text-sm text-ink-soft">{t.subtitle}</p></div>
        <PeriodForm path={`/admin/books/reports/${kind}`} from={p.from} to={p.to} extra={extra} single={asOn} />
      </div>
      {kind === "ledger" && (
        <form action="/admin/books/reports/ledger" className="flex flex-wrap items-end gap-2 text-sm">
          <input type="hidden" name="from" value={p.from} /><input type="hidden" name="to" value={p.to} />
          <label className="grid gap-1"><span className="text-xs text-ink-soft">Account</span>
            <select name="account" defaultValue={sp.account ?? ""} className="input py-1.5">{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select></label>
          <label className="grid gap-1"><span className="text-xs text-ink-soft">Party (optional)</span><input name="party" defaultValue={sp.party ?? ""} className="input py-1.5" placeholder="Supplier or business name" /></label>
          <button className="btn-ghost py-1.5">Show</button>
        </form>
      )}
      {t.note && <p className="rounded-xl bg-grain-50 px-4 py-3 text-sm">{t.note}</p>}
      <ReportTable t={t} />
      <p className="text-xs text-ink-soft">Books start on {p.startDay}. Sales, credit notes, online payments and payouts, business payments, COD, wallet, purchases and supplier payments post automatically; everything else is a voucher.</p>
    </div>
  );
}
