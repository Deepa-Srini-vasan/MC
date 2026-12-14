import Link from "next/link";
import { db } from "@/lib/db";
import { QUOTE_STATUS } from "@/lib/b2b";
import { pageGuard } from "../../guard";
import { B2BTabs, b2bCounts } from "../B2BTabs";

export const metadata = { title: "Quotes" };

export default async function AdminQuotes() {
  await pageGuard("b2b");
  const [quotes, counts] = await Promise.all([
    db.quote.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { business: true, _count: { select: { items: true } } } }),
    b2bCounts(),
  ]);
  quotes.sort((a, b) => Number(b.status === "REQUESTED") - Number(a.status === "REQUESTED"));
  return (
    <div className="grid gap-5">
      <h1 className="text-2xl font-bold">Business (B2B)</h1>
      <B2BTabs active="quotes" counts={counts} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft"><tr><th className="px-4 py-3">Quote</th><th>Business</th><th>Requested</th><th>Products</th><th className="px-4">Status</th></tr></thead>
          <tbody className="divide-y divide-line">
            {quotes.map((q) => (
              <tr key={q.id} className={q.status === "REQUESTED" ? "bg-grain-50/60" : ""}>
                <td className="px-4 py-3"><Link href={`/admin/b2b/quotes/${q.id}`} className="font-semibold text-leaf-700 hover:underline">{q.number}</Link></td>
                <td>{q.business.businessName}</td>
                <td>{q.createdAt.toLocaleDateString("en-IN")}</td>
                <td className="tnum">{q._count.items}</td>
                <td className="px-4">{q.status === "REQUESTED" ? <span className="pill bg-grain-500 text-ink">Needs pricing</span> : QUOTE_STATUS[q.status]}</td>
              </tr>
            ))}
            {quotes.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-ink-soft">No quote requests yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
