import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { istShort } from "@/lib/core/ist";
import { canSend, conversionStats, CONVERSION_DAYS } from "@/lib/marketing/campaigns";
import { describeSegment, parseSegment } from "@/lib/marketing/segmentRules";
import { followupSummary } from "@/lib/orders/followups";
import { pageGuard } from "../guard";
import { Icon } from "../icons";
import { STATUS_PILL } from "./shared";
import { deleteCampaign } from "../../campaignActions";
import { RowActions } from "../RowActions";

export const metadata = { title: "Broadcasts" };

export default async function Campaigns() {
  const me = await pageGuard("customers");
  const campaigns = await db.campaign.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  const [conv, auto] = await Promise.all([conversionStats(campaigns.filter((c) => c.status === "SENT" || c.status === "SENDING" || c.status === "CANCELLED").map((c) => c.id)), followupSummary()]);
  const canManageSettings = me.role === "ADMIN";

  return (
    <div className="grid max-w-6xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Broadcasts</h1>
          <p className="text-sm text-ink-soft">WhatsApp and SMS offers to a chosen group of customers. Customers who opted out are never messaged.</p>
        </div>
        <Link href="/admin/campaigns/new" className="btn-primary"><Icon name="megaphone" className="h-4 w-4" /> New broadcast</Link>
      </div>

      <section className="card grid gap-3 p-5" aria-labelledby="auto-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="auto-h" className="font-bold">Automatic messages</h2>
          {canManageSettings && <Link href="/admin/settings#reviewRequestDays" className="text-sm text-leaf-700 hover:underline">Change in Settings →</Link>}
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {[
            { key: "review", icon: "star", title: "Review request", s: auto.review, what: (d: number) => `${d} days after delivery, for products not yet reviewed` },
            { key: "reorder", icon: "repeat", title: "Reorder reminder", s: auto.reorder, what: (d: number) => `${d} days after delivery, with a Buy again link (skipped if they've reordered or subscribed)` },
          ].map((a) => (
            <li key={a.key} className="flex items-start gap-3 rounded-2xl border border-line bg-white p-3">
              <span className={`clay h-10 w-10 shrink-0 ${a.s.on ? "bg-leaf-100 text-leaf-700" : "bg-line text-ink-faint"}`}><Icon name={a.icon} className="h-5 w-5" /></span>
              <div className="grid gap-0.5 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {a.title}
                  <span className={`pill ${a.s.on ? "bg-leaf-100 text-leaf-800" : "bg-line text-ink-soft"}`}>{a.s.on ? "On" : "Off"}</span>
                </p>
                <p className="text-ink-soft">{a.s.on ? a.what(a.s.days) : "Turned off (set the days above 0 in Settings)."}</p>
                <p className="tnum text-xs text-ink-faint">{a.s.sent30} sent in the last 30 days</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-ink-faint">Both count as offers: they aren&apos;t sent to customers who opted out, and include the opt-out link.</p>
      </section>

      <section aria-labelledby="list-h" className="grid gap-3">
        <h2 id="list-h" className="sr-only">All broadcasts</h2>
        {campaigns.length === 0 && (
          <div className="card grid justify-items-start gap-2 p-6">
            <p className="font-semibold">No broadcasts yet</p>
            <p className="text-sm text-ink-soft">Start with a saved audience like &ldquo;Lapsed 60+ days&rdquo; and a coupon to win customers back.</p>
            <Link href="/admin/campaigns/new" className="btn-primary">Create your first broadcast</Link>
          </div>
        )}
        {campaigns.length > 0 && (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-line text-left text-xs uppercase">
                <tr>
                  <th scope="col" className="px-5 py-3">Broadcast</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="text-right">Audience</th>
                  <th scope="col" className="text-right">Sent / failed</th>
                  <th scope="col" className="text-right" title={`Recipients who ordered within ${CONVERSION_DAYS} days`}>Ordered ({CONVERSION_DAYS} days)</th>
                  <th scope="col" className="px-5 text-right">Revenue</th>
                  <th scope="col" className="row-actions px-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {campaigns.map((c) => {
                  const st = STATUS_PILL[c.status] ?? { label: c.status, cls: "bg-line" };
                  const seg = parseSegment(c.segment).segment;
                  const cv = conv.get(c.id);
                  const rate = cv && c.sentCount ? Math.round((cv.buyers / c.sentCount) * 1000) / 10 : null;
                  const when = c.status === "SCHEDULED" && c.scheduledAt ? `Sends ${istShort(c.scheduledAt)}` : c.sentAt ? `Sent ${istShort(c.sentAt)}` : c.startedAt ? `Started ${istShort(c.startedAt)}` : `Created ${istShort(c.createdAt)}`;
                  return (
                    <tr key={c.id} className="align-top hover:bg-leaf-50">
                      <td className="px-5 py-3">
                        <Link href={`/admin/campaigns/${c.id}`} className="font-semibold text-leaf-700 hover:underline">{c.name}</Link>
                        <span className="pill ml-2 bg-white text-ink-soft ring-1 ring-line">{c.channel === "SMS" ? "SMS" : "WhatsApp"}</span>
                        <p className="text-xs text-ink-soft">{seg ? describeSegment(seg) : "—"}</p>
                        <p className="text-xs text-ink-faint">{when}</p>
                      </td>
                      <td className="py-3"><span className={`pill ${st.cls}`}>{st.label}</span></td>
                      <td className="tnum py-3 text-right">{c.status === "DRAFT" || c.status === "SCHEDULED" ? "—" : c.audienceCount.toLocaleString("en-IN")}</td>
                      <td className="tnum py-3 text-right">{c.sentCount.toLocaleString("en-IN")}{c.failedCount > 0 && <span className="text-red-700"> / {c.failedCount}</span>}</td>
                      <td className="tnum py-3 text-right">{cv ? <>{cv.buyers}{rate != null && <span className="block text-xs text-ink-faint">{rate}%</span>}</> : "—"}</td>
                      <td className="tnum px-5 py-3 text-right font-semibold">{cv ? rupees(cv.revenuePaise) : "—"}</td>
                      <td className="row-actions px-4 py-3"><RowActions label={c.name} view={`/admin/campaigns/${c.id}`} del={c.status === "DRAFT" ? { action: deleteCampaign, id: c.id, confirm: `Delete the draft “${c.name}”? This can't be undone.`, name: "Delete draft" } : undefined} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!canSend(me.role) && <p className="text-sm text-ink-soft">You can create drafts. Only admins and managers can send or schedule.</p>}
        <p className="text-xs text-ink-faint">Revenue counts confirmed orders placed by recipients within {CONVERSION_DAYS} days of their message. A customer who got two broadcasts counts for both.</p>
      </section>
    </div>
  );
}
