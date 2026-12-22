import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { getSettings } from "@/lib/core/settings";
import { ACTIVE_REQUEST_STATUSES, DATA_REQUEST_STATUSES, DATA_REQUEST_TYPES, type DataRequestStatus, type DataRequestType } from "@/lib/core/privacyRules";
import { pageGuard } from "../../guard";
import { CloseRequestForm, RecordRequestForm, RequestNoteForm } from "./PrivacyAdminForms";

export const metadata = { title: "Privacy requests" };

const VIEWS = { open: "Open", overdue: "Overdue", done: "Done", rejected: "Rejected", cancelled: "Cancelled", all: "All" } as const;
type View = keyof typeof VIEWS;
const SOURCE: Record<string, string> = { CUSTOMER: "Account", PUBLIC: "Public form", STAFF: "Staff" };
const dateTime = (d: Date) => d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default async function PrivacyRequests({ searchParams }: { searchParams: Promise<{ view?: string; type?: string }> }) {
  const staff = await pageGuard("customers");
  const sp = await searchParams;
  const view: View = sp.view && sp.view in VIEWS ? (sp.view as View) : "open";
  const type = sp.type && sp.type in DATA_REQUEST_TYPES ? (sp.type as DataRequestType) : null;
  const now = new Date();
  const where: Prisma.DataRequestWhereInput = {
    ...(type ? { type } : {}),
    ...(view === "open" ? { status: { in: ACTIVE_REQUEST_STATUSES } }
      : view === "overdue" ? { status: "OPEN", dueAt: { lt: now } }
      : view === "all" ? {} : { status: view.toUpperCase() }),
  };
  const [rows, counts, settings] = await Promise.all([
    db.dataRequest.findMany({
      where, orderBy: view === "open" || view === "overdue" ? { dueAt: "asc" } : { createdAt: "desc" }, take: 200,
      include: { user: { select: { id: true, name: true, phone: true, deletedAt: true } } },
    }),
    db.dataRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    getSettings(),
  ]);
  const countOf = (s: DataRequestStatus) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const overdue = await db.dataRequest.count({ where: { status: "OPEN", dueAt: { lt: now } } });
  const qs = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const m = { view: view === "open" ? undefined : view, type: type ?? undefined, ...over };
    for (const [k, v] of Object.entries(m)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : "";
  };
  const chip = (on: boolean) => `pill border px-3 py-1 ${on ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`;
  const isAdmin = staff.role === "ADMIN";

  return (
    <div className="grid gap-5">
      <div>
        <Link href="/admin/customers" className="text-sm text-ink-soft hover:underline">← Customers</Link>
        <h1 className="page-title">Privacy requests</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-soft">
          Data downloads, corrections, account deletions and complaints under India&apos;s data protection law. Answer each by its due date ({settings.privacyResponseDays} days, set in Settings).
          Customers download their own data and schedule their own deletion from their account; those appear here for the record. Check who is asking before acting on a request from the public form or by phone.
          {isAdmin ? " Admins can download a customer's data or delete an account from the customer's page." : " Only an admin can download a customer's data or delete an account."}
        </p>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Request counts">
        {([["Open", countOf("OPEN")], ["Overdue", overdue], ["Deletions scheduled", countOf("SCHEDULED")], ["Done", countOf("DONE")]] as const).map(([l, v]) => (
          <div key={l} className="card p-4"><p className="text-xs uppercase text-ink-soft">{l}</p><p className={`tnum mt-1 text-xl font-bold ${l === "Overdue" && v ? "text-red-700" : ""}`}>{v}</p></div>
        ))}
      </section>

      <nav className="flex flex-wrap gap-2" aria-label="Filter by status">
        {(Object.keys(VIEWS) as View[]).map((v) => <Link key={v} href={`/admin/customers/privacy${qs({ view: v === "open" ? undefined : v })}`} className={chip(view === v)} aria-current={view === v ? "page" : undefined}>{VIEWS[v]}</Link>)}
      </nav>
      <nav className="flex flex-wrap gap-2" aria-label="Filter by type">
        <Link href={`/admin/customers/privacy${qs({ type: undefined })}`} className={chip(!type)}>All types</Link>
        {(Object.keys(DATA_REQUEST_TYPES) as DataRequestType[]).map((k) => <Link key={k} href={`/admin/customers/privacy${qs({ type: k })}`} className={chip(type === k)}>{DATA_REQUEST_TYPES[k]}</Link>)}
      </nav>

      <ul className="grid gap-3">
        {rows.map((r) => {
          const late = r.status === "OPEN" && r.dueAt < now;
          const who = r.user
            ? <Link href={`/admin/customers/${r.user.id}`} className="font-semibold text-leaf-700 hover:underline">{r.user.deletedAt ? "Deleted account" : r.user.name ?? r.user.phone}</Link>
            : <span className="font-semibold">{r.name ?? "No name"}</span>;
          return (
            <li key={r.id} className="card grid gap-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <b className="tnum">{r.number}</b>
                <span className="pill bg-leaf-100 text-leaf-800">{DATA_REQUEST_TYPES[r.type as DataRequestType] ?? r.type}</span>
                <span className={`pill ${r.status === "OPEN" ? "bg-grain-100 text-grain-700" : r.status === "SCHEDULED" ? "bg-red-100 text-red-800" : "bg-line text-ink-soft"}`}>{DATA_REQUEST_STATUSES[r.status as DataRequestStatus] ?? r.status}</span>
                <span className="text-xs text-ink-soft">{SOURCE[r.source] ?? r.source} · {dateTime(r.createdAt)}</span>
                {r.status === "OPEN" && <span className={`text-xs font-semibold ${late ? "text-red-700" : "text-ink-soft"}`}>{late ? "Overdue: was due" : "Due"} {day(r.dueAt)}</span>}
                {r.status === "SCHEDULED" && r.scheduledFor && <span className="text-xs font-semibold text-red-700">Deletes on {day(r.scheduledFor)} (daily job)</span>}
              </div>
              <div className="grid gap-1 text-sm">
                <p>{who}{!r.user?.deletedAt && (r.phone || r.email) && <span className="text-ink-soft"> · {[r.phone, r.email].filter(Boolean).join(" · ")}</span>}</p>
                {r.message && <p className="whitespace-pre-wrap break-words rounded-lg bg-leaf-50 p-3">{r.message}</p>}
                {r.walletWaivedPaise > 0 && <p className="text-xs text-red-800">Customer agreed to give up a wallet balance of {rupees(r.walletWaivedPaise)}.</p>}
                {r.resolution && <p className="text-ink-soft"><b>Answer:</b> {r.resolution}</p>}
                {r.handledBy && r.closedAt && <p className="text-xs text-ink-faint">Closed {dateTime(r.closedAt)} by {r.handledBy}</p>}
                {r.staffNote && <p className="whitespace-pre-wrap text-xs text-ink-soft"><b>Notes:</b> {r.staffNote}</p>}
              </div>
              {(r.status === "OPEN" || r.status === "SCHEDULED") && (
                <details className="rounded-lg border border-line p-3">
                  <summary className="cursor-pointer text-sm font-semibold">Work on this request</summary>
                  <div className="mt-3 grid gap-4 md:grid-cols-2">
                    <RequestNoteForm id={r.id} />
                    <div className="grid content-start gap-2">
                      <CloseRequestForm id={r.id} canComplete={r.type !== "DELETION"} />
                      {r.type === "DELETION" && r.user && !r.user.deletedAt && (
                        <p className="text-xs text-ink-soft">{isAdmin ? <>To delete now, use <Link href={`/admin/customers/${r.user.id}#privacy`} className="text-leaf-700 underline">the customer&apos;s page</Link>. </> : null}Rejecting stops a scheduled deletion and tells the customer why.</p>
                      )}
                    </div>
                  </div>
                </details>
              )}
            </li>
          );
        })}
        {rows.length === 0 && <li className="card p-6 text-center text-sm text-ink-soft">No requests here.</li>}
      </ul>

      <section className="card grid gap-3 p-5" aria-labelledby="rr-h">
        <h2 id="rr-h" className="font-bold">Record a request received by phone, email or in person</h2>
        <p className="text-sm text-ink-soft">If the mobile number matches a customer it is linked to their account. Deletions are recorded from the customer&apos;s page.</p>
        <RecordRequestForm types={(Object.entries(DATA_REQUEST_TYPES) as [string, string][]).filter(([k]) => k !== "DELETION")} />
      </section>
    </div>
  );
}
