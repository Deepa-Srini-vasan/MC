import Link from "next/link";
import { db } from "@/lib/db";
import { rupees } from "@/lib/money";
import { BUSINESS_STATUS_LABEL, TIERS, creditPosition } from "@/lib/b2b";
import { pageGuard } from "../guard";
import { B2BTabs, b2bCounts } from "./B2BTabs";

export const metadata = { title: "Business accounts" };

export default async function B2BAccounts({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await pageGuard("b2b");
  const { status } = await searchParams;
  const [accounts, counts] = await Promise.all([
    db.businessAccount.findMany({ where: status ? { status } : {}, orderBy: [{ createdAt: "desc" }], include: { user: true } }),
    b2bCounts(),
  ]);
  accounts.sort((a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING"));
  const positions = await Promise.all(accounts.map((a) => creditPosition(a)));
  const chip = (s?: string) => `pill border px-3 py-1 ${status === s ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`;
  return (
    <div className="grid gap-5">
      <h1 className="text-2xl font-bold">Business (B2B)</h1>
      <B2BTabs active="accounts" counts={counts} />
      <div className="flex flex-wrap gap-2">
        <Link href="/admin/b2b" className={chip(undefined)}>All</Link>
        {Object.entries(BUSINESS_STATUS_LABEL).map(([k, l]) => <Link key={k} href={`/admin/b2b?status=${k}`} className={chip(k)}>{l}</Link>)}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-4 py-3">Business</th><th>Type</th><th>GSTIN</th><th>Location</th><th>Status</th><th className="text-right">Credit terms</th><th className="px-4 text-right">Outstanding</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {accounts.map((a, i) => (
              <tr key={a.id} className={a.status === "PENDING" ? "bg-grain-50/60" : ""}>
                <td className="px-4 py-3"><Link href={`/admin/b2b/${a.id}`} className="font-semibold text-leaf-700 hover:underline">{a.businessName}</Link><span className="block text-xs text-ink-faint">{a.contactName} · {a.user.phone}</span></td>
                <td>{TIERS[a.tier as keyof typeof TIERS]?.label ?? a.tier}</td>
                <td className="font-mono text-xs">{a.gstin}</td>
                <td>{a.city}, {a.state}</td>
                <td><span className={`pill ${a.status === "PENDING" ? "bg-grain-500 text-ink" : a.status === "APPROVED" ? "bg-leaf-100 text-leaf-800" : "bg-line text-ink-soft"}`}>{BUSINESS_STATUS_LABEL[a.status]}</span></td>
                <td className="tnum text-right">{a.creditDays ? `${rupees(a.creditLimitPaise)} · ${a.creditDays}d` : "Prepaid"}</td>
                <td className={`tnum px-4 text-right ${positions[i].overduePaise ? "font-semibold text-red-700" : ""}`}>{positions[i].outstandingPaise ? rupees(positions[i].outstandingPaise) : "—"}{positions[i].overduePaise > 0 && <span className="block text-[11px]">{rupees(positions[i].overduePaise)} overdue</span>}</td>
              </tr>
            ))}
            {accounts.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-ink-soft">No business accounts yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
