import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { istDay } from "@/lib/finance/reports";
import { VOUCHER_TYPES } from "@/lib/finance/booksRules";
import { pageGuard } from "../../../guard";
import { ActionForm } from "../../../products/ActionForm";
import { cancelVoucher } from "../../../../booksActions";

export const metadata = { title: "Voucher" };

export default async function VoucherPage({ params }: { params: Promise<{ id: string }> }) {
  await pageGuard("books");
  const { id } = await params;
  const v = await db.voucher.findUnique({ where: { id }, include: { lines: { include: { account: true } } } });
  if (!v) notFound();
  const total = v.lines.reduce((s, l) => s + l.debitPaise, 0);
  return (
    <div className="grid max-w-3xl gap-5">
      <div>
        <Link href="/admin/books/vouchers" className="text-sm text-ink-soft hover:underline">← Expenses & vouchers</Link>
        <h1 className="page-title"><span className="font-mono">{v.number}</span> · {VOUCHER_TYPES[v.type as keyof typeof VOUCHER_TYPES]?.label ?? v.type}
          {v.cancelledAt && <span className="pill ml-2 bg-red-100 align-middle text-sm text-red-800">Cancelled</span>}</h1>
        <p className="text-sm text-ink-soft">{istDay(v.date)} · {v.narration}{v.reference ? ` · Ref ${v.reference}` : ""}{v.partyName ? ` · ${v.partyName}` : ""}{v.partyGstin ? ` (${v.partyGstin})` : ""}</p>
        <p className="text-xs text-ink-soft">Entered by {v.createdBy} on {v.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}{v.cancelledAt ? ` · cancelled by ${v.cancelledBy} on ${v.cancelledAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}` : ""}</p>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-leaf-50 text-left text-xs text-ink-soft"><tr><th className="p-2.5">Account</th><th className="p-2.5">Party</th><th className="p-2.5 text-right">Debit</th><th className="p-2.5 text-right">Credit</th></tr></thead>
          <tbody>
            {v.lines.map((l) => (
              <tr key={l.id} className="border-t border-line">
                <td className="p-2.5"><Link href={`/admin/books/reports/ledger?account=${l.account.code}`} className="underline">{l.account.code} {l.account.name}</Link></td>
                <td className="p-2.5">{l.party}</td>
                <td className="p-2.5 tnum text-right">{l.debitPaise ? rupees(l.debitPaise, { decimals: true }) : ""}</td>
                <td className="p-2.5 tnum text-right">{l.creditPaise ? rupees(l.creditPaise, { decimals: true }) : ""}</td>
              </tr>
            ))}
            <tr className="border-t border-line bg-paper font-bold"><td className="p-2.5" colSpan={2}>Total</td><td className="p-2.5 tnum text-right">{rupees(total, { decimals: true })}</td><td className="p-2.5 tnum text-right">{rupees(total, { decimals: true })}</td></tr>
          </tbody>
        </table>
      </div>
      {!v.cancelledAt && (
        <details className="card p-4">
          <summary className="cursor-pointer text-sm font-semibold text-red-700">Cancel this voucher</summary>
          <ActionForm action={cancelVoucher} className="mt-3 grid gap-2" confirm="Cancel this voucher? It will no longer count in the books.">
            <input type="hidden" name="id" value={v.id} />
            <label className="label" htmlFor="reason">Reason</label>
            <input id="reason" name="reason" maxLength={200} className="input" placeholder="E.g. entered twice" />
            <p className="text-xs text-ink-soft">To correct a voucher, cancel it and enter it again. Cancelled vouchers stay listed for the record.</p>
            <button className="justify-self-start rounded-full bg-red-700 px-4 py-1.5 text-sm font-bold text-white">Cancel voucher</button>
          </ActionForm>
        </details>
      )}
    </div>
  );
}
