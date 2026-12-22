import Link from "next/link";
import { rupees } from "@/lib/core/money";
import { pageGuard } from "../guard";
import { TierBadge } from "@/components/TierBadge";
import { CUSTOMER_FILTERS, CUSTOMER_SORTS, findCustomers, readCustomerQuery, type CustomerFilter } from "./query";
import { RowActions } from "../RowActions";
import { unblockCustomer } from "../../switchActions";

export const metadata = { title: "Customers" };

const PAGE_SIZE = 50;

export default async function Customers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await pageGuard("customers");
  const sp = await searchParams;
  const { q, filter, sort } = readCustomerQuery(sp);
  const page = Math.max(1, Math.floor(Number(sp.page) || 1));
  const all = await findCustomers({ q, filter, sort });
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const users = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const qs = (over: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { q: q || undefined, filter: filter === "all" ? undefined : filter, sort: sort === "newest" ? undefined : sort, ...over };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "") p.set(k, String(v));
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const chip = (f: CustomerFilter) => `pill border px-3 py-1 ${filter === f ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`;
  const exportQs = qs({ page: undefined });

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Customers</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/customers/privacy" className="btn-ghost py-1.5">Privacy requests</Link>
          <Link href="/admin/notifications" className="btn-ghost py-1.5">Messages sent</Link>
          <a href={`/api/admin/customers/export${exportQs}`} className="btn-ghost py-1.5" download>Export CSV</a>
          <Link href="/admin/customers/newsletter" className="btn-ghost py-1.5">Newsletter sign-ups</Link>
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-2">
        {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
        <div className="min-w-0 flex-1 sm:max-w-sm">
          <label htmlFor="cq" className="sr-only">Search customers</label>
          <input id="cq" name="q" defaultValue={q} className="input" placeholder="Name, phone or email" />
        </div>
        <div>
          <label htmlFor="csort" className="sr-only">Sort by</label>
          <select id="csort" name="sort" defaultValue={sort} className="input py-2">
            {Object.entries(CUSTOMER_SORTS).map(([k, l]) => <option key={k} value={k}>Sort: {l}</option>)}
          </select>
        </div>
        <button className="btn-ghost">Apply</button>
      </form>

      <nav className="flex flex-wrap gap-2" aria-label="Filter customers">
        {(Object.keys(CUSTOMER_FILTERS) as CustomerFilter[]).map((f) => (
          <Link key={f} href={`/admin/customers${qs({ filter: f === "all" ? undefined : f, page: undefined })}`} className={chip(f)} aria-current={filter === f ? "page" : undefined}>
            {CUSTOMER_FILTERS[f]}
          </Link>
        ))}
      </nav>

      <p className="text-sm text-ink-soft">{all.length} customer{all.length === 1 ? "" : "s"}{q && <> matching &ldquo;{q}&rdquo;</>}</p>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-4 py-3">Customer</th><th>Phone</th><th>Joined</th><th className="text-right">Orders</th><th className="text-right">Lifetime value</th><th className="pl-4">Last order</th><th className="px-4 text-right">Points</th><th scope="col" className="row-actions px-4">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-leaf-50">
                <td className="px-4 py-3">
                  <Link href={`/admin/customers/${u.id}`} className="font-semibold text-leaf-700 hover:underline">{u.deletedAt ? "Deleted account" : u.name ?? "Unnamed"}</Link>
                  {u.loyaltyTier !== "MEMBER" && <TierBadge tier={u.loyaltyTier} className="ml-2" />}
                  {u.blocked && <span className="pill ml-2 bg-red-100 text-red-800">Blocked</span>}
                  {u.deletedAt && <span className="pill ml-2 bg-line text-ink-soft">Deleted {u.deletedAt.toLocaleDateString("en-IN")}</span>}
                  {u.marketingOptOut && <span className="pill ml-2 bg-line text-ink-soft">Opted out</span>}
                  {u.email && <span className="block text-xs text-ink-faint">{u.email}</span>}
                </td>
                <td className="tnum">{u.deletedAt ? "—" : u.phone}</td>
                <td>{u.createdAt.toLocaleDateString("en-IN")}</td>
                <td className="tnum text-right">{u.orders}{u.orders > 1 && <span className="pill ml-2 bg-grain-100 text-grain-700">Repeat</span>}</td>
                <td className="tnum text-right">{rupees(u.ltvPaise)}</td>
                <td className="pl-4">{u.lastOrderAt ? u.lastOrderAt.toLocaleDateString("en-IN") : "—"}</td>
                <td className="tnum px-4 text-right">{u.points}</td>
                <td className="row-actions px-4"><RowActions label={`customer ${u.name ?? u.id}`} view={`/admin/customers/${u.id}`}
                  toggle={u.blocked ? { action: unblockCustomer, id: u.id, on: false, onLabel: "Unblock" } : undefined}>
                  {/* Blocking needs a written reason, so it opens the form on the customer's page. */}
                  {!u.blocked && !u.deletedAt && <a href={`/admin/customers/${u.id}#block`} className="btn-ghost h-8 whitespace-nowrap !px-3 text-xs text-red-700" aria-label={`Block customer ${u.name ?? u.id}`}>Block…</a>}
                </RowActions></td>
              </tr>
            ))}
            {users.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-ink-soft">{q || filter !== "all" ? "No customers match these filters." : "No customers yet."}</td></tr>}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <nav className="flex items-center justify-between gap-3 text-sm" aria-label="Pages">
          {page > 1 ? <Link href={`/admin/customers${qs({ page: page - 1 })}`} className="btn-ghost py-1.5">← Previous</Link> : <span />}
          <span className="text-ink-soft">Page {page} of {pages}</span>
          {page < pages ? <Link href={`/admin/customers${qs({ page: page + 1 })}`} className="btn-ghost py-1.5">Next →</Link> : <span />}
        </nav>
      )}
      <p className="text-xs text-ink-faint">Orders and lifetime value leave out cancelled and unpaid orders. Open a customer to adjust their points, add a staff note or block them.</p>
    </div>
  );
}
