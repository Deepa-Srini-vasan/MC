import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { istShort, toIstInput } from "@/lib/core/ist";
import { siteUrl } from "@/lib/core/site";
import { BATCH_SIZE, canSend, conversionStats, CONVERSION_DAYS } from "@/lib/marketing/campaigns";
import { EMPTY_SEGMENT, describeSegment, maskPhone, parseSegment } from "@/lib/marketing/segmentRules";
import { cancelCampaign, deleteCampaign, duplicateCampaign, sendNextBatch, unscheduleCampaign } from "../../../campaignActions";
import { pageGuard } from "../../guard";
import { CampaignEditor } from "../CampaignEditor";
import { CampaignButton } from "../CampaignButton";
import { STATUS_PILL, editorData } from "../shared";

export const metadata = { title: "Broadcast" };

const RECIPIENT_PILL: Record<string, string> = {
  PENDING: "bg-line text-ink-soft",
  SENT: "bg-leaf-100 text-leaf-800",
  FAILED: "bg-red-50 text-red-800",
  SKIPPED: "bg-grain-100 text-grain-700",
};

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold text-ink-soft">{label}</p>
      <p className="tnum mt-1 text-xl font-bold">{value}</p>
      {hint && <p className="text-xs text-ink-faint">{hint}</p>}
    </div>
  );
}

export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await pageGuard("customers");
  const { id } = await params;
  const sp = await searchParams;
  const c = await db.campaign.findUnique({ where: { id } });
  if (!c) notFound();
  const sender = canSend(me.role);
  const segment = parseSegment(c.segment).segment ?? EMPTY_SEGMENT;
  const st = STATUS_PILL[c.status] ?? { label: c.status, cls: "bg-line" };
  const editable = c.status === "DRAFT" || c.status === "SCHEDULED";

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <Link href="/admin/campaigns" className="text-sm text-ink-soft hover:underline">← Broadcasts</Link>
        <h1 className="flex flex-wrap items-center gap-2 page-title">{c.name} <span className={`pill ${st.cls}`}>{st.label}</span></h1>
        <p className="text-sm text-ink-soft">
          {c.channel === "SMS" ? "SMS" : "WhatsApp"} · {describeSegment(segment)} · created by <span className="tnum">{maskPhone(c.createdBy)}</span>
          {c.status === "SCHEDULED" && c.scheduledAt && <> · sends <b>{istShort(c.scheduledAt)}</b> (India time)</>}
        </p>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        {c.status === "SCHEDULED" && sender && <CampaignButton action={unscheduleCampaign} id={c.id} label="Unschedule" />}
        {(c.status === "SENDING" || c.status === "SCHEDULED") && sender && (
          <CampaignButton action={cancelCampaign} id={c.id} label="Stop broadcast" className="btn-ghost text-red-700" confirm="Stop this broadcast? Messages already sent stay sent; nobody else will get it. This can't be undone." />
        )}
        <CampaignButton action={duplicateCampaign} id={c.id} label="Copy as new draft" />
        {c.status === "DRAFT" && <CampaignButton action={deleteCampaign} id={c.id} label="Delete draft" className="btn-ghost text-red-700" confirm="Delete this draft? This can't be undone." />}
      </div>
    </div>
  );

  const flash = sp.started ? "Sending has started. The first batch went out; the rest follow automatically every few minutes."
    : sp.scheduled ? "Scheduled. It will go out at the chosen time."
    : sp.saved ? "Draft saved." : null;

  if (editable) {
    const { choices, coupons, minSchedule } = await editorData();
    return (
      <div className="grid max-w-6xl gap-5">
        {header}
        {flash && <p role="status" className="rounded-xl bg-leaf-50 px-4 py-2 text-sm text-leaf-800">{flash}</p>}
        <CampaignEditor
          initial={{ id: c.id, name: c.name, channel: c.channel, segment, message: c.message, couponCode: c.couponCode ?? "", link: c.link ?? "", status: c.status, scheduledAt: toIstInput(c.scheduledAt) }}
          choices={choices}
          coupons={coupons}
          canSend={sender}
          siteUrl={siteUrl()}
          minSchedule={minSchedule}
        />
      </div>
    );
  }

  const page = Math.max(1, Number(sp.page) || 1);
  const filter = ["SENT", "FAILED", "SKIPPED", "PENDING"].includes(sp.status ?? "") ? sp.status! : undefined;
  const PER = 50;
  const [recips, total, pending, conv] = await Promise.all([
    db.campaignRecipient.findMany({ where: { campaignId: c.id, ...(filter ? { status: filter } : {}) }, orderBy: [{ sentAt: "desc" }, { id: "asc" }], skip: (page - 1) * PER, take: PER }),
    db.campaignRecipient.count({ where: { campaignId: c.id, ...(filter ? { status: filter } : {}) } }),
    db.campaignRecipient.count({ where: { campaignId: c.id, status: "PENDING" } }),
    conversionStats([c.id]),
  ]);
  const users = await db.user.findMany({ where: { id: { in: recips.map((r) => r.userId) } }, select: { id: true, name: true } });
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const cv = conv.get(c.id) ?? { buyers: 0, orders: 0, revenuePaise: 0 };
  const done = c.sentCount + c.failedCount + c.skippedCount;
  const pct = c.audienceCount ? Math.round((done / c.audienceCount) * 100) : 100;
  const pages = Math.max(1, Math.ceil(total / PER));
  const qs = (p: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== "") u.set(k, String(v));
    const s = u.toString();
    return s ? `?${s}` : "";
  };

  return (
    <div className="grid max-w-6xl gap-5">
      {header}
      {flash && <p role="status" className="rounded-xl bg-leaf-50 px-4 py-2 text-sm text-leaf-800">{flash}</p>}

      {c.status === "SENDING" && (
        <section className="card grid gap-3 p-5" aria-labelledby="prog-h">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="prog-h" className="font-bold">Sending: {done.toLocaleString("en-IN")} of {c.audienceCount.toLocaleString("en-IN")}</h2>
            {sender && pending > 0 && <CampaignButton action={sendNextBatch} id={c.id} label={`Send next ${Math.min(BATCH_SIZE, pending)} now`} />}
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-leaf-50" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Sending progress">
            <div className="h-full rounded-full bg-leaf-500" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-ink-soft">Messages go out in batches of {BATCH_SIZE} every few minutes. You can leave this page.</p>
        </section>
      )}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-5" aria-label="Results">
        <Stat label="Audience" value={c.audienceCount.toLocaleString("en-IN")} hint={c.startedAt ? `Fixed at ${istShort(c.startedAt)}` : undefined} />
        <Stat label="Sent" value={c.sentCount.toLocaleString("en-IN")} hint={c.sentAt ? `Finished ${istShort(c.sentAt)}` : undefined} />
        <Stat label="Skipped / failed" value={<>{c.skippedCount} <span className="text-ink-faint">/</span> <span className={c.failedCount ? "text-red-700" : ""}>{c.failedCount}</span></>} hint="Skipped: opted out or blocked since" />
        <Stat label={`Ordered within ${CONVERSION_DAYS} days`} value={cv.buyers} hint={c.sentCount ? `${Math.round((cv.buyers / c.sentCount) * 1000) / 10}% of sent · ${cv.orders} orders` : undefined} />
        <Stat label="Revenue" value={rupees(cv.revenuePaise)} hint="From those orders" />
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="card overflow-x-auto" aria-labelledby="rec-h">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5">
            <h2 id="rec-h" className="font-bold">Recipients</h2>
            <nav aria-label="Filter recipients" className="flex flex-wrap gap-1.5 text-xs">
              {[["", "All"], ["SENT", "Sent"], ["SKIPPED", "Skipped"], ["FAILED", "Failed"], ["PENDING", "Waiting"]].map(([v, l]) => (
                <Link key={v} href={`/admin/campaigns/${c.id}${qs({ status: v })}`} aria-current={(filter ?? "") === v ? "page" : undefined}
                  className={`pill border ${(filter ?? "") === v ? "border-leaf-500 bg-leaf-100 text-leaf-800" : "border-line bg-white text-ink-soft"}`}>{l}</Link>
              ))}
            </nav>
          </div>
          <table className="mt-3 w-full min-w-[560px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase">
              <tr><th scope="col" className="px-5 py-2">Customer</th><th scope="col">Mobile</th><th scope="col">Status</th><th scope="col">When</th><th scope="col" className="px-5">Ordered</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {recips.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-2"><Link href={`/admin/customers/${r.userId}`} className="text-leaf-700 hover:underline">{nameOf.get(r.userId) ?? "Customer"}</Link></td>
                  <td className="tnum text-ink-soft">{maskPhone(r.phone)}</td>
                  <td><span className={`pill ${RECIPIENT_PILL[r.status] ?? ""}`}>{r.status === "PENDING" ? "Waiting" : r.status.toLowerCase()}</span>{r.error && <span className="block text-xs text-ink-faint">{r.error}</span>}</td>
                  <td className="text-xs text-ink-soft">{r.sentAt ? istShort(r.sentAt) : "—"}</td>
                  <td className="px-5">{r.orderedAfter ? <span className="pill bg-leaf-100 text-leaf-800">Yes</span> : "—"}</td>
                </tr>
              ))}
              {recips.length === 0 && <tr><td colSpan={5} className="px-5 py-6 text-center text-ink-soft">Nobody here.</td></tr>}
            </tbody>
          </table>
          {pages > 1 && (
            <nav aria-label="Recipient pages" className="flex items-center justify-between px-5 py-3 text-sm">
              {page > 1 ? <Link className="text-leaf-700 hover:underline" href={`/admin/campaigns/${c.id}${qs({ status: filter, page: page - 1 })}`}>← Previous</Link> : <span />}
              <span className="text-ink-soft">Page {page} of {pages}</span>
              {page < pages ? <Link className="text-leaf-700 hover:underline" href={`/admin/campaigns/${c.id}${qs({ status: filter, page: page + 1 })}`}>Next →</Link> : <span />}
            </nav>
          )}
        </section>

        <aside className="card grid content-start gap-3 p-4" aria-label="Message sent">
          <p className="text-sm font-bold">Message</p>
          <div className={`rounded-2xl p-3 ${c.channel === "SMS" ? "bg-sky-50" : "bg-[#e7f8dc]"}`}>
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{c.message}{"\n\n"}Reply STOP or tap (opt-out link) to stop offers</p>
          </div>
          <dl className="grid gap-1 text-xs text-ink-soft">
            <div><dt className="inline font-semibold">Coupon: </dt><dd className="inline font-mono">{c.couponCode ?? "none"}</dd></div>
            <div><dt className="inline font-semibold">Link: </dt><dd className="inline break-all">{c.link ?? "none"}</dd></div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
