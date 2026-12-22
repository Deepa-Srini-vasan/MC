import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { requireApprovedBusiness, QUOTE_STATUS, canOrder } from "@/lib/b2b/b2b";
import { QuoteActions } from "./QuoteActions";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { localizeProducts } from "@/lib/core/translate";

export default async function QuoteDetail({ params }: { params: Promise<{ number: string }> }) {
  const b = await requireApprovedBusiness();
  const { number } = await params;
  const q = await db.quote.findFirst({
    where: { number, businessId: b.id },
    include: { items: { include: { variant: { include: { product: true } } } }, order: true },
  });
  if (!q) notFound();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const names = new Map((await localizeProducts(q.items.map((i) => ({ id: i.variant.product.id, name: i.variant.product.name })))).map((p) => [p.id, p.name]));
  const priced = q.status !== "REQUESTED";
  const goods = q.items.reduce((s, i) => s + (i.unitPaise ?? 0) * i.qty, 0);
  return (
    <div className="grid max-w-3xl gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/b2b/quotes" className="text-sm text-ink-soft hover:underline">← {t("b2b.quotes.back")}</Link>
          <h2 className="text-2xl font-bold">{t("b2b.quotes.title", { number: q.number })}</h2>
          <p className="text-sm text-ink-soft">{t("b2b.quotes.requested", { date: formatDate(q.createdAt, locale) })}{q.validUntil && priced ? ` · ${t("b2b.quotes.validUntil", { date: formatDate(q.validUntil, locale) })}` : ""}</p>
        </div>
        <span className="pill bg-leaf-100 px-3 py-1 text-sm text-leaf-800">{t.dyn(`b2b.quotes.status.${q.status}`, undefined, QUOTE_STATUS[q.status] ?? q.status)}</span>
      </div>
      {q.status === "REQUESTED" && <p className="rounded-lg bg-leaf-50 px-4 py-3 text-sm">{t("b2b.quotes.waiting")}</p>}
      <section className="card overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft"><tr><th className="px-4 py-3">{t("b2b.quotes.product")}</th><th className="text-right">{t("b2b.quotes.units")}</th><th className="text-right">{t("b2b.quotes.rate")}</th><th className="px-4 text-right">{t("b2b.quotes.amount")}</th></tr></thead>
          <tbody className="tnum divide-y divide-line">
            {q.items.map((i) => (
              <tr key={i.id}>
                <td className="px-4 py-2.5 font-sans">{names.get(i.variant.product.id) ?? i.variant.product.name}<span className="block text-xs text-ink-faint">{i.variant.label}</span></td>
                <td className="text-right">{i.qty}</td>
                <td className="text-right">{priced && i.unitPaise ? rupees(i.unitPaise, { decimals: true }) : "—"}</td>
                <td className="px-4 text-right">{priced && i.unitPaise ? rupees(i.unitPaise * i.qty) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {priced && (
          <dl className="tnum grid gap-1 border-t border-line p-4 text-sm sm:ml-auto sm:max-w-xs">
            <div className="flex justify-between"><dt>{t("b2b.quotes.goods")}</dt><dd>{rupees(goods)}</dd></div>
            <div className="flex justify-between"><dt>{t("b2b.quotes.freight")}</dt><dd>{q.freightPaise ? rupees(q.freightPaise) : t("common.free")}</dd></div>
            <div className="flex justify-between font-bold"><dt>{t("b2b.quotes.totalGst")}</dt><dd>{rupees(goods + q.freightPaise)}</dd></div>
          </dl>
        )}
      </section>
      {q.buyerNote && <p className="text-sm"><b>{t("b2b.quotes.yourNote")}</b> {q.buyerNote}</p>}
      {q.salesNote && <p className="text-sm"><b>{t("b2b.quotes.salesNote")}</b> {q.salesNote}</p>}
      {priced && q.status !== "DECLINED" && q.status !== "EXPIRED" && <span className="flex flex-wrap gap-2"><a href={`/proforma/${q.number}`} target="_blank" className="btn-ghost">{t("b2b.quotes.proforma")}</a><a href={`/proforma/${q.number}/pdf`} className="btn-ghost" download>{t("b2b.quotes.proformaPdf")}</a></span>}
      {q.status === "SENT" && canOrder(b) && <QuoteActions number={q.number} creditDays={b.creditDays} />}
      {q.order && <Link href={`/b2b/orders/${q.order.number}`} className="btn-primary justify-self-start">{t("b2b.quotes.viewOrder", { number: q.order.number })}</Link>}
    </div>
  );
}
