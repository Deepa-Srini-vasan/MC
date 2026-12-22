import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { pageGuard } from "../guard";

export const metadata = { title: "Activity log" };

const PAGE_SIZE = 50;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type Search = { area?: string; staff?: string; from?: string; to?: string; page?: string };

/** Admin page a log row points at, when we know its type from the area. */
function targetHref(area: string, targetId: string | null) {
  if (!targetId) return null;
  switch (area) {
    case "orders":
    case "delivery":
      return `/admin/orders/${encodeURIComponent(targetId)}`;
    case "products":
      return `/admin/products/${encodeURIComponent(targetId)}`;
    case "customers":
      return `/admin/customers/${encodeURIComponent(targetId)}`;
    case "users":
      return `/admin/users/${encodeURIComponent(targetId)}`;
    case "b2b":
      return `/admin/b2b/${encodeURIComponent(targetId)}`;
    default:
      return null;
  }
}

const fmt = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Search> }) {
  await pageGuard("users");
  const sp = await searchParams;
  const area = sp.area ?? "";
  const staff = sp.staff ?? "";
  const from = sp.from && DATE_RE.test(sp.from) ? sp.from : "";
  const to = sp.to && DATE_RE.test(sp.to) ? sp.to : "";
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);

  const createdAt: Prisma.DateTimeFilter = {};
  if (from) createdAt.gte = new Date(`${from}T00:00:00+05:30`);
  if (to) createdAt.lte = new Date(`${to}T23:59:59.999+05:30`);
  const where: Prisma.ActivityLogWhereInput = {
    ...(area ? { area } : {}),
    ...(staff ? { actor: staff } : {}),
    ...(from || to ? { createdAt } : {}),
  };

  const [rows, total, areas, actors] = await Promise.all([
    db.activityLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    db.activityLog.count({ where }),
    db.activityLog.groupBy({ by: ["area"], orderBy: { area: "asc" } }),
    db.activityLog.groupBy({ by: ["actor"] }),
  ]);
  const people = await db.user.findMany({ where: { phone: { in: actors.map((a) => a.actor) } }, select: { phone: true, name: true } });
  const nameOf = new Map(people.map((p) => [p.phone, p.name]));
  const staffOptions = actors
    .map((a) => ({ phone: a.actor, name: nameOf.get(a.actor) ?? null }))
    .sort((a, b) => (a.name ?? a.phone).localeCompare(b.name ?? b.phone));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = !!(area || staff || from || to);

  const pageHref = (p: number) => {
    const q = new URLSearchParams();
    if (area) q.set("area", area);
    if (staff) q.set("staff", staff);
    if (from) q.set("from", from);
    if (to) q.set("to", to);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return `/admin/activity${s ? `?${s}` : ""}`;
  };

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="page-title">Activity log</h1>
        <p className="mt-1 text-sm text-ink-soft">What staff changed in the admin panel, newest first. Order status changes are also kept on each order’s timeline.</p>
      </div>

      <form className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]" aria-label="Filter activity">
        <div>
          <label htmlFor="f-area" className="label">Area</label>
          <select id="f-area" name="area" defaultValue={area} className="input">
            <option value="">All areas</option>
            {areas.map((a) => <option key={a.area} value={a.area}>{a.area}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="f-staff" className="label">Staff</label>
          <select id="f-staff" name="staff" defaultValue={staff} className="input">
            <option value="">Everyone</option>
            {staffOptions.map((s) => <option key={s.phone} value={s.phone}>{s.name ? `${s.name} (${s.phone})` : s.phone}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="f-from" className="label">From</label>
          <input id="f-from" name="from" type="date" defaultValue={from} className="input" />
        </div>
        <div>
          <label htmlFor="f-to" className="label">To</label>
          <input id="f-to" name="to" type="date" defaultValue={to} className="input" />
        </div>
        <div className="flex items-end gap-2">
          <button className="btn-primary">Filter</button>
          {filtered && <Link href="/admin/activity" className="btn-ghost">Clear</Link>}
        </div>
      </form>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <caption className="sr-only">Staff activity, newest first</caption>
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-4 py-3">Time</th><th>Staff</th><th>Area</th><th>Action</th><th>Target</th><th className="px-4">Detail</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => {
              const href = targetHref(r.area, r.targetId);
              const label = r.target ?? r.targetId ?? "—";
              const name = nameOf.get(r.actor);
              return (
                <tr key={r.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 tnum"><time dateTime={r.createdAt.toISOString()}>{fmt.format(r.createdAt)}</time></td>
                  <td className="py-3">{name ?? "Unknown"}<span className="block text-xs tnum text-ink-faint">{r.actor}</span></td>
                  <td className="py-3"><span className="pill bg-leaf-50 text-leaf-800">{r.area}</span></td>
                  <td className="whitespace-nowrap py-3">{r.action}</td>
                  <td className="py-3">{href ? <Link href={href} className="font-semibold text-leaf-700 hover:underline">{label}</Link> : label}</td>
                  <td className="max-w-xs break-words px-4 py-3 text-ink-soft">{r.detail ?? ""}</td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-ink-soft">{filtered ? "Nothing matches these filters." : "No activity recorded yet."}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {total > 0 && (
        <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-ink-soft">
            Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}
          </span>
          <span className="flex gap-2">
            {page > 1 ? <Link href={pageHref(page - 1)} className="btn-ghost" rel="prev">← Newer</Link> : <span className="btn-ghost opacity-50" aria-disabled="true">← Newer</span>}
            <span className="self-center tnum">Page {Math.min(page, pages)} of {pages}</span>
            {page < pages ? <Link href={pageHref(page + 1)} className="btn-ghost" rel="next">Older →</Link> : <span className="btn-ghost opacity-50" aria-disabled="true">Older →</span>}
          </span>
        </nav>
      )}
    </div>
  );
}
