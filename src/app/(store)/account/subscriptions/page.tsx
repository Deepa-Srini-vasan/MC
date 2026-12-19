import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { readSession } from "@/lib/auth";
import { rupees } from "@/lib/money";
import { FREQUENCIES, SUB_STATUS_LABEL } from "@/lib/subscriptions";
import { manageSubscription, updateSubscriptionItem } from "./actions";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { localizeProducts } from "@/lib/translate";

/** Keys of account.subs.reasons → the English text stored as the cancel reason. */
const CANCEL_REASONS = [
  ["stock", "Too much stock at home"],
  ["dislike", "Didn’t like the product"],
  ["price", "Too expensive"],
  ["moving", "Moving / travelling"],
  ["otherReason", "Other"],
] as const;

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("account.meta.subscriptions"), robots: { index: false } };
}

export default async function MySubscriptions() {
  const s = await readSession();
  if (!s) redirect("/login?next=/account/subscriptions");
  const subs = await db.subscription.findMany({
    where: { userId: s.uid },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    include: {
      items: { include: { variant: { include: { product: true } } } },
      orders: { orderBy: { createdAt: "desc" }, take: 3, select: { number: true, status: true, totalPaise: true, createdAt: true, paymentStatus: true } },
    },
  });
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const productNames = new Map(
    (await localizeProducts(subs.flatMap((x) => x.items.map((i) => ({ id: i.variant.product.id, name: i.variant.product.name }))))).map((p) => [p.id, p.name]),
  );
  const freqLabel = (d: number) => t.dyn(`account.subs.freq.d${d}`, undefined, t("account.subs.everyDays", { count: d }));
  return (
    <div className="wrap grid max-w-3xl gap-6 py-10">
      <div>
        <Link href="/account" className="text-sm text-ink-soft hover:underline">← {t("account.backToAccount")}</Link>
        <h1 className="text-3xl font-bold">{t("account.meta.subscriptions")}</h1>
      </div>
      {subs.length === 0 && (
        <div className="card grid justify-items-start gap-3 p-6">
          <p>{t("account.subs.none")}</p>
          <Link href="/c/all" className="btn-primary">{t("account.subs.browse")}</Link>
        </div>
      )}
      {subs.map((sub) => {
        const unpaid = sub.orders.find((o) => o.status === "PENDING_PAYMENT");
        const goods = sub.items.reduce((t, i) => t + i.variant.pricePaise * i.qty, 0);
        const each = goods - Math.floor((goods * sub.discountPct) / 100);
        const closed = sub.status === "CANCELLED";
        return (
          <section key={sub.id} className={`card grid gap-4 p-5 ${closed ? "opacity-70" : ""}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold">{t("account.subs.heading", { freq: freqLabel(sub.frequencyDays), pct: sub.discountPct })}</h2>
                <p className="text-sm text-ink-soft">
                  {closed
                    ? t("account.subs.cancelledOn", { date: sub.cancelledAt ? formatDate(sub.cancelledAt, locale) : "" })
                    : sub.status === "PAUSED"
                      ? t("account.subs.pausedUntil", { date: sub.pausedUntil ? formatDate(sub.pausedUntil, locale) : "" })
                      : t("account.subs.nextDelivery", { date: formatDate(sub.nextRunAt, locale, { weekday: "short", day: "numeric", month: "short" }) })}
                  {" · "}{t("account.subs.perBox", { amount: rupees(each) })}
                </p>
              </div>
              <span className={`pill ${sub.status === "ACTIVE" ? "bg-leaf-100 text-leaf-800" : sub.status === "PAYMENT_ISSUE" ? "bg-red-100 text-red-800" : "bg-line text-ink-soft"}`}>{t.dyn(`account.subs.status.${sub.status}`, undefined, SUB_STATUS_LABEL[sub.status] ?? sub.status)}</span>
            </div>

            {unpaid && !closed && (
              <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm text-grain-700">
                {t("account.subs.unpaid", { number: unpaid.number })} <Link href={`/pay/${unpaid.number}`} className="font-semibold underline">{t("account.subs.pay", { amount: rupees(unpaid.totalPaise) })}</Link>
              </p>
            )}
            {sub.mandateStatus === "PENDING" && !unpaid && !closed && <p className="text-xs text-ink-soft">{t("account.subs.autopay")}</p>}

            <ul className="divide-y divide-line rounded-lg border border-line">
              {sub.items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                  <span className="min-w-0"><b>{productNames.get(i.variant.product.id) ?? i.variant.product.name}</b><span className="block text-xs text-ink-soft">{t("account.subs.each", { label: i.variant.label, price: rupees(i.variant.pricePaise) })}</span></span>
                  {!closed && (
                    <form action={updateSubscriptionItem} className="flex items-center gap-2">
                      <input type="hidden" name="id" value={sub.id} />
                      <input type="hidden" name="itemId" value={i.id} />
                      <label className="sr-only" htmlFor={`q-${i.id}`}>{t("account.subs.quantity")}</label>
                      <input id={`q-${i.id}`} name="qty" type="number" min={0} max={20} defaultValue={i.qty} className="input tnum w-20 py-1.5" />
                      <button className="btn-ghost py-1.5">{t("account.subs.update")}</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>

            {!closed && (
              <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
                <form action={manageSubscription} className="flex items-start gap-2">
                  <input type="hidden" name="id" value={sub.id} />
                  <input type="hidden" name="op" value="frequency" />
                  <label htmlFor={`f-${sub.id}`} className="sr-only">{t("account.subs.frequency")}</label>
                  <select id={`f-${sub.id}`} name="frequencyDays" defaultValue={sub.frequencyDays} className="input min-w-0 py-2">
                    {FREQUENCIES.map((f) => <option key={f.days} value={f.days}>{freqLabel(f.days)}</option>)}
                  </select>
                  <button className="btn-ghost shrink-0">{t("account.subs.change")}</button>
                </form>
                <div className="flex flex-wrap gap-2">
                  {sub.status !== "PAUSED" && (
                    <form action={manageSubscription}><input type="hidden" name="id" value={sub.id} /><input type="hidden" name="op" value="skip" />
                      <button className="btn-ghost">{t("account.subs.skip")}</button></form>
                  )}
                  {sub.status === "PAUSED" ? (
                    <form action={manageSubscription}><input type="hidden" name="id" value={sub.id} /><input type="hidden" name="op" value="resume" />
                      <button className="btn-primary">{t("account.subs.resume")}</button></form>
                  ) : (
                    <form action={manageSubscription} className="flex gap-2"><input type="hidden" name="id" value={sub.id} /><input type="hidden" name="op" value="pause" />
                      <label htmlFor={`w-${sub.id}`} className="sr-only">{t("account.subs.pauseFor")}</label>
                      <select id={`w-${sub.id}`} name="weeks" className="input w-auto py-2">{[2, 4, 8].map((w) => <option key={w} value={w}>{t("account.subs.weeks", { count: w })}</option>)}</select>
                      <button className="btn-ghost">{t("account.subs.pause")}</button></form>
                  )}
                </div>
                <details className="sm:col-span-2">
                  <summary className="cursor-pointer text-sm text-red-700 underline">{t("account.subs.cancel")}</summary>
                  <form action={manageSubscription} className="mt-2 flex flex-wrap gap-2">
                    <input type="hidden" name="id" value={sub.id} /><input type="hidden" name="op" value="cancel" />
                    <label htmlFor={`r-${sub.id}`} className="sr-only">{t("account.subs.reason")}</label>
                    <select id={`r-${sub.id}`} name="reason" className="input w-auto py-2">
                      {CANCEL_REASONS.map(([k, en]) => <option key={k} value={en}>{t.dyn(`account.subs.reasons.${k}`, undefined, en)}</option>)}
                    </select>
                    <button className="btn-ghost text-red-700">{t("account.subs.confirmCancel")}</button>
                  </form>
                </details>
              </div>
            )}

            {sub.orders.length > 0 && (
              <p className="text-xs text-ink-soft">{t("account.subs.recent")} {sub.orders.map((o, k) => <span key={o.number}>{k > 0 && ", "}<Link href={`/order/${o.number}`} className="underline">{o.number}</Link></span>)}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
