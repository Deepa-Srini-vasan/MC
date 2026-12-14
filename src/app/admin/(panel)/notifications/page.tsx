import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db, ci } from "@/lib/db";
import { pageGuard } from "../guard";

export const metadata = { title: "Messages sent" };

const PAGE_SIZE = 50;
const CHANNELS = { WHATSAPP: "WhatsApp", SMS: "SMS", EMAIL: "Email" } as const;
const STATUS_STYLE: Record<string, string> = { SENT: "bg-leaf-100 text-leaf-800", FAILED: "bg-red-100 text-red-800", LOGGED: "bg-line text-ink-soft", OFF: "border border-line bg-white text-ink-soft" };

export default async function Notifications({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await pageGuard("customers");
  const sp = await searchParams;
  const channel = sp.channel && sp.channel in CHANNELS ? sp.channel : "";
  const template = (sp.template ?? "").trim().slice(0, 60);
  const status = (sp.status ?? "").trim().slice(0, 20).toUpperCase();
  const q = (sp.q ?? "").replace(/[^\d@.a-zA-Z_+-]/g, "").slice(0, 80);
  const page = Math.max(1, Math.floor(Number(sp.page) || 1));

  const where: Prisma.NotificationWhereInput = {};
  if (channel) where.channel = channel;
  if (template) where.template = template;
  if (status) where.status = status;
  if (q) where.to = ci(q.replace(/^(\+?91)(?=\d{10}$)/, ""));

  const [rows, total, templates, statuses] = await Promise.all([
    db.notification.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    db.notification.count({ where }),
    db.notification.groupBy({ by: ["template"], orderBy: { template: "asc" } }),
    db.notification.groupBy({ by: ["status"], orderBy: { status: "asc" } }),
  ]);
  // Link each recipient to their customer page when they have one.
  const people = await db.user.findMany({ where: { role: "CUSTOMER", phone: { in: [...new Set(rows.map((r) => r.to))] } }, select: { id: true, phone: true, name: true } });
  const personOf = new Map(people.map((p) => [p.phone, p]));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const qs = (over: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ channel, template, status, q, ...over })) if (v !== undefined && v !== "") p.set(k, String(v));
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const filtered = !!(channel || template || status || q);

  return (
    <div className="grid gap-5">
      <div>
        <Link href="/admin/customers" className="text-sm text-ink-soft hover:underline">← Customers</Link>
        <h1 className="text-2xl font-bold">Messages sent</h1>
        <p className="text-sm text-ink-soft">Every WhatsApp, SMS and email the store has sent, newest first.</p>
      </div>

      <form className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_10rem_14rem_10rem_auto] lg:items-end">
        <div>
          <label htmlFor="nq" className="label">Phone or email</label>
          <input id="nq" name="q" defaultValue={q} className="input" placeholder="e.g. 98765 43210" inputMode="search" />
        </div>
        <div>
          <label htmlFor="nch" className="label">Channel</label>
          <select id="nch" name="channel" defaultValue={channel} className="input">
            <option value="">All channels</option>
            {Object.entries(CHANNELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="ntp" className="label">Template</label>
          <select id="ntp" name="template" defaultValue={template} className="input">
            <option value="">All templates</option>
            {templates.map((t) => <option key={t.template} value={t.template}>{t.template}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="nst" className="label">Status</label>
          <select id="nst" name="status" defaultValue={status} className="input">
            <option value="">All statuses</option>
            {statuses.map((s) => <option key={s.status} value={s.status}>{s.status.toLowerCase()}</option>)}
          </select>
        </div>
        <div className="flex gap-2">
          <button className="btn-primary">Filter</button>
          {filtered && <Link href="/admin/notifications" className="btn-ghost">Clear</Link>}
        </div>
      </form>

      <p className="text-sm text-ink-soft">{total.toLocaleString("en-IN")} message{total === 1 ? "" : "s"}</p>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-4 py-3">Time</th><th>Channel</th><th>To</th><th>Template</th><th>Status</th><th className="px-4">Message</th></tr>
          </thead>
          <tbody className="divide-y divide-line align-top">
            {rows.map((n) => {
              const person = personOf.get(n.to);
              return (
                <tr key={n.id}>
                  <td className="whitespace-nowrap px-4 py-3">{n.createdAt.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td className="py-3">{CHANNELS[n.channel as keyof typeof CHANNELS] ?? n.channel}</td>
                  <td className="py-3">
                    <span className="tnum">{n.to}</span>
                    {person && <Link href={`/admin/customers/${person.id}`} className="block text-xs text-leaf-700 hover:underline">{person.name ?? "View customer"}</Link>}
                  </td>
                  <td className="py-3"><Link href={`/admin/notifications${qs({ template: n.template, page: undefined })}`} className="text-xs hover:underline">{n.template}</Link></td>
                  <td className="py-3"><span className={`pill ${STATUS_STYLE[n.status] ?? "bg-grain-100 text-grain-700"}`}>{n.status.toLowerCase()}</span></td>
                  <td className="max-w-md px-4 py-3">
                    {n.body.length > 90 ? (
                      <details>
                        <summary className="cursor-pointer">{n.body.slice(0, 90)}… <span className="text-xs text-leaf-700">Show all</span></summary>
                        <p className="mt-1 whitespace-pre-wrap break-words text-ink-soft">{n.body}</p>
                      </details>
                    ) : <span className="break-words">{n.body}</span>}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-ink-soft">{filtered ? "No messages match these filters." : "No messages sent yet."}</td></tr>}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <nav className="flex items-center justify-between gap-3 text-sm" aria-label="Pages">
          {page > 1 ? <Link href={`/admin/notifications${qs({ page: page - 1 })}`} className="btn-ghost py-1.5">← Newer</Link> : <span />}
          <span className="text-ink-soft">Page {page} of {pages}</span>
          {page < pages ? <Link href={`/admin/notifications${qs({ page: page + 1 })}`} className="btn-ghost py-1.5">Older →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
