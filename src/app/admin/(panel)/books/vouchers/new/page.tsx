import Link from "next/link";
import { loadAccounts } from "@/lib/finance/books";
import { isVoucherType } from "@/lib/finance/booksRules";
import { istDay } from "@/lib/finance/reports";
import { homeState } from "@/lib/finance/tax";
import { pageGuard } from "../../../guard";
import { VoucherForm } from "../VoucherForm";

export const metadata = { title: "New voucher" };

export default async function NewVoucher({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await pageGuard("books");
  const sp = await searchParams;
  const accounts = (await loadAccounts()).filter((a) => a.isActive && a.systemKey !== "openingDiff");
  const ok = (s?: string) => (s && /^[\w .,:/()₹-]{0,120}$/.test(s) ? s : undefined);
  return (
    <div className="grid max-w-4xl gap-4">
      <div>
        <Link href="/admin/books/vouchers" className="text-sm text-ink-soft hover:underline">← Expenses & vouchers</Link>
        <h1 className="page-title">New voucher</h1>
      </div>
      <VoucherForm
        accounts={accounts.map((a) => ({ id: a.id, code: a.code, name: a.name, nature: a.nature, group: a.group, gstRatePct: a.gstRatePct, systemKey: a.systemKey ?? null }))}
        today={istDay(new Date())}
        homeState={homeState()}
        prefill={{
          type: sp.type && isVoucherType(sp.type) ? sp.type : undefined,
          date: sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : undefined,
          amount: sp.amount && /^\d+(\.\d{1,2})?$/.test(sp.amount) ? sp.amount : undefined,
          narration: ok(sp.narration), reference: ok(sp.reference),
          fromAccount: ok(sp.fromAccount), toAccount: ok(sp.toAccount),
          statementLineId: ok(sp.line), back: sp.back?.startsWith("/admin/books") ? sp.back : undefined,
        }}
      />
    </div>
  );
}
