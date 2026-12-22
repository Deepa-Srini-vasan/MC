import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { istDay } from "@/lib/finance/reports";
import { VOUCHER_TYPES, isVoucherType } from "@/lib/finance/booksRules";
import { pageGuard } from "../../guard";
import { BooksNav } from "../BooksNav";
import { RowActions } from "../../RowActions";

export const metadata = { title: "Expenses & vouchers" };

export default async function Vouchers({ searchParams }: { searchParams: Promise<{ type?: string; q?: string; cancelled?: string }> }) {
  await pageGuard("books");
  const sp = await searchParams;
  const type = sp.type && isVoucherType(sp.type) ? sp.type : undefined;
  const q = (sp.q ?? "").trim().slice(0, 60);
  const vouchers = await db.voucher.findMany({
    where: {
      ...(type ? { type } : {}),
      ...(sp.cancelled ? {} : { cancelledAt: null }),
      ...(q ? { OR: [{ number: { contains: q } }, { narration: { contains: q } }, { partyName: { contains: q } }, { reference: { contains: q } }] } : {}),
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 300,
    include: { lines: { select: { debitPaise: true } } },
  });
  const chip = (on: boolean) => `pill border px-3 py-1 ${on ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white hover:border-leaf-500"}`;
  return (
    <div className="grid gap-5">
      <BooksNav current="/admin/books/vouchers" title="Expenses & vouchers">
        <Link href="/admin/books/vouchers/new?type=EXPENSE" className="btn-primary py-1.5">Add expense</Link>
        <Link href="/admin/books/vouchers/new?type=PAYMENT" className="btn-ghost py-1.5">Other voucher</Link>
      </BooksNav>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link href="/admin/books/vouchers" className={chip(!type)}>All</Link>
        {Object.entries(VOUCHER_TYPES).map(([k, v]) => <Link key={k} href={`/admin/books/vouchers?type=${k}`} className={chip(type === k)}>{v.label}</Link>)}
        <form className="ml-auto flex gap-2">{type && <input type="hidden" name="type" value={type} />}<input name="q" defaultValue={q} placeholder="Search number, party, narration" className="input py-1.5" /><button className="btn-ghost py-1.5">Search</button></form>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-leaf-50 text-left text-xs text-ink-soft"><tr><th className="p-2.5">Date</th><th className="p-2.5">No.</th><th className="p-2.5">Type</th><th className="p-2.5">Narration</th><th className="p-2.5">Party</th><th className="p-2.5 text-right">Amount</th><th className="row-actions p-2.5">Actions</th></tr></thead>
          <tbody>
            {vouchers.map((v) => (
              <tr key={v.id} className={`border-t border-line ${v.cancelledAt ? "text-ink-soft line-through" : ""}`}>
                <td className="p-2.5 tnum">{istDay(v.date)}</td>
                <td className="p-2.5"><Link href={`/admin/books/vouchers/${v.id}`} className="font-mono underline">{v.number}</Link></td>
                <td className="p-2.5">{VOUCHER_TYPES[v.type as keyof typeof VOUCHER_TYPES]?.label ?? v.type}</td>
                <td className="p-2.5">{v.narration}</td>
                <td className="p-2.5">{v.partyName}</td>
                <td className="p-2.5 tnum text-right">{rupees(v.lines.reduce((s, l) => s + l.debitPaise, 0), { decimals: true })}</td>
                <td className="row-actions p-2.5"><RowActions label={`voucher ${v.number}`} view={`/admin/books/vouchers/${v.id}`} /></td>
              </tr>
            ))}
            {!vouchers.length && <tr><td colSpan={7} className="p-6 text-center text-ink-soft">No vouchers yet. Sales, payments, purchases and supplier payments are already in the books automatically; add expenses and other money movements here.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-soft"><Link href="/admin/books/vouchers?cancelled=1" className="underline">Show cancelled vouchers too</Link></p>
    </div>
  );
}
