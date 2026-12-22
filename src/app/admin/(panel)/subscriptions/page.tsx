import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { SUB_STATUS_LABEL, frequencyLabel } from "@/lib/orders/subscriptions";
import { runRenewalsNow, adminSubscriptionAction } from "../../actions";
import { pageGuard } from "../guard";

export const metadata = { title: "Subscriptions" };

export default async function AdminSubscriptions({ searchParams }: { searchParams: Promise<{ status?: string; ran?: string }> }) {
  await pageGuard("subscriptions");
  const { status, ran } = await searchParams;
  const subs = await db.subscription.findMany({
    where: status ? { status } : {},
    orderBy: { nextRunAt: "asc" },
    take: 300,
    include: { user: true, items: { include: { variant: { include: { product: true } } } }, _count: { select: { orders: true } } },
  });
  const all = await db.subscription.findMany({ where: { status: "ACTIVE" }, include: { items: { include: { variant: true } } } });
  // Monthly recurring revenue estimate: value per box × boxes per month.
  const mrr = all.reduce((t, s) => {
    const goods = s.items.reduce((a, i) => a + i.variant.pricePaise * i.qty, 0);
    return t + (goods * (100 - s.discountPct)) / 100 * (30 / s.frequencyDays);
  }, 0);
  const counts = await db.subscription.groupBy({ by: ["status"], _count: true });
  const n = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const result = ran ? (JSON.parse(ran) as { charged: number; payLinks: number; skipped: number; reminded: number; resumed: number; errors: string[] }) : null;
  const chip = (s?: string) => `pill border px-3 py-1 ${status === s ? "border-leaf-700 bg-leaf-700 text-white" : "border-line bg-white"}`;
  const now = new Date();

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Subscriptions</h1>
        <form action={runRenewalsNow}><button className="btn-primary">Run due renewals now</button></form>
      </div>
      {result && (
        <p className="rounded-lg bg-leaf-50 px-4 py-3 text-sm">
          Renewals run: {result.charged} charged by AutoPay, {result.payLinks} sent a payment link, {result.skipped} skipped (out of stock), {result.reminded} reminders sent, {result.resumed} resumed.
          {result.errors.length > 0 && <span className="block text-red-700">Errors: {result.errors.join("; ")}</span>}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-4">
        {[["Active", String(n("ACTIVE"))], ["Est. monthly revenue", rupees(Math.round(mrr))], ["Paused", String(n("PAUSED"))], ["Payment needed", String(n("PAYMENT_ISSUE"))]].map(([l, v]) => (
          <div key={l} className="card grid gap-1 p-4"><span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{l}</span><span className="tnum text-2xl font-bold">{v}</span></div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/admin/subscriptions" className={chip(undefined)}>All</Link>
        {Object.entries(SUB_STATUS_LABEL).map(([k, l]) => <Link key={k} href={`/admin/subscriptions?status=${k}`} className={chip(k)}>{l}</Link>)}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-4 py-3">Customer</th><th>Items</th><th>Frequency</th><th>Next box</th><th>AutoPay</th><th className="text-right">Boxes</th><th>Status</th><th className="px-4" /></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {subs.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-3">{s.user.name ?? s.shipName}<span className="block text-xs text-ink-faint">{s.user.phone} · {s.shipCity}</span></td>
                <td className="text-xs">{s.items.map((i) => `${i.variant.product.name} (${i.variant.label}) × ${i.qty}`).join(", ")}</td>
                <td className="whitespace-nowrap">{frequencyLabel(s.frequencyDays)}<span className="block text-xs text-ink-faint">{s.discountPct}% off</span></td>
                <td className={`whitespace-nowrap ${s.status === "ACTIVE" && s.nextRunAt <= now ? "font-semibold text-grain-700" : ""}`}>{s.status === "CANCELLED" ? "—" : s.nextRunAt.toLocaleDateString("en-IN")}</td>
                <td className="text-xs">{s.payMode === "AUTOPAY" ? s.mandateStatus.toLowerCase() : "pay link"}</td>
                <td className="tnum text-right">{s._count.orders}</td>
                <td><span className="pill bg-leaf-100 text-leaf-800">{SUB_STATUS_LABEL[s.status]}</span>{s.cancelReason && <span className="block text-[11px] text-ink-faint">{s.cancelReason}</span>}</td>
                <td className="px-4">
                  {s.status !== "CANCELLED" && (
                    <div className="flex gap-2">
                      <form action={adminSubscriptionAction}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="op" value="due-now" /><button className="text-xs text-leaf-700 underline">Make due now</button></form>
                      <form action={adminSubscriptionAction}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="op" value="cancel" /><button className="text-xs text-red-700 underline">Cancel</button></form>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {subs.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-ink-soft">No subscriptions yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-faint">In production a scheduler calls <code>/api/cron/subscriptions</code> every hour; this button runs the same job by hand.</p>
    </div>
  );
}
