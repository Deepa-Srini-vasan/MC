import Link from "next/link";
import { db } from "@/lib/core/db";
import { pageGuard } from "../../guard";

export const metadata = { title: "Newsletter sign-ups" };
const when = (d: Date | null) => (d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "—");

/** Email newsletter list (QA-093): footer sign-ups, double opt-in. Export the confirmed list for the mailing tool. */
export default async function NewsletterPage() {
  await pageGuard("customers");
  const [confirmed, pending, stopped, recent] = await Promise.all([
    db.newsletterSubscriber.count({ where: { confirmedAt: { not: null }, unsubscribedAt: null } }),
    db.newsletterSubscriber.count({ where: { confirmedAt: null, unsubscribedAt: null } }),
    db.newsletterSubscriber.count({ where: { unsubscribedAt: { not: null } } }),
    db.newsletterSubscriber.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
  ]);
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin/customers" className="text-sm text-leaf-700 underline">← Customers</Link>
          <h1 className="page-title">Newsletter sign-ups</h1>
          <p className="text-sm text-ink-soft">People who signed up in the store footer. Only confirmed addresses (they tapped the link in the email) should get newsletters; every newsletter must carry their unsubscribe link.</p>
        </div>
        <a href="/api/admin/newsletter" className="btn-primary">Download confirmed list (CSV)</a>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[["Confirmed", confirmed], ["Waiting for confirmation", pending], ["Unsubscribed", stopped]].map(([l, n]) => (
          <div key={l as string} className="card p-4"><p className="text-xs text-ink-soft">{l}</p><p className="tnum text-2xl font-bold">{n}</p></div>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-leaf-50 text-left text-xs text-ink-soft"><tr><th className="p-3">Email</th><th className="p-3">Status</th><th className="p-3">Signed up</th><th className="p-3">Confirmed</th><th className="p-3">Language</th></tr></thead>
          <tbody>
            {recent.map((s) => (
              <tr key={s.id} className="border-t border-line">
                <td className="p-3 font-mono text-xs">{s.email}</td>
                <td className="p-3">{s.unsubscribedAt ? "Unsubscribed" : s.confirmedAt ? "Confirmed" : "Waiting"}</td>
                <td className="p-3">{when(s.createdAt)}</td>
                <td className="p-3">{when(s.confirmedAt)}</td>
                <td className="p-3">{s.language}</td>
              </tr>
            ))}
            {!recent.length && <tr><td colSpan={5} className="p-6 text-center text-ink-soft">No sign-ups yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
