import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { requireApprovedBusiness, B2B_PAYMENT_LABEL, orderBalance } from "@/lib/b2b/b2b";
import { OrderTimeline } from "@/components/OrderTimeline";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { rich } from "../../../account/rich";
import { getStoreLegal, LEGAL_ENTITY } from "@/lib/content/storeContent";


export default async function B2BOrderDetail({ params }: { params: Promise<{ number: string }> }) {
  const b = await requireApprovedBusiness();
  const { number } = await params;
  const o = await db.order.findFirst({
    where: { number, businessId: b.id },
    include: { items: true, events: { orderBy: { createdAt: "asc" } }, payments: { orderBy: { receivedAt: "asc" } }, creditNotes: { select: { totalPaise: true } } },
  });
  if (!o) notFound();
  const balance = orderBalance(o);
  const [t, locale, legal] = await Promise.all([getT(), getLocale(), getStoreLegal()]);
  // Shown to buyers paying by bank transfer; edited in Admin → Store info & banner → Legal & bank details.
  const BANK = { name: legal.bankAccountName || LEGAL_ENTITY, account: legal.bankAccount || "[to be added]", ifsc: legal.bankIfsc || "[to be added]", bank: legal.bankName || "[to be added]" };
  const payLabel = (m: string) => t.dyn(`b2b.payment.${m}`, undefined, B2B_PAYMENT_LABEL[m] ?? m);
  return (
    <div className="grid max-w-4xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/b2b/orders" className="text-sm text-ink-soft hover:underline">← {t("b2b.orderDetail.back")}</Link>
          <h2 className="text-2xl font-bold">{o.number}</h2>
          <p className="text-sm text-ink-soft">{formatDate(o.createdAt, locale)}{o.poNumber ? ` · ${t("b2b.orderDetail.po", { number: o.poNumber })}` : ""} · {payLabel(o.paymentMethod)}</p>
        </div>
        <span className="pill bg-leaf-100 px-3 py-1 text-sm text-leaf-800">{t.dyn(`order.status.${o.status}`, undefined, ORDER_STATUS_LABEL[o.status] ?? o.status)}</span>
      </div>

      {(o.paymentMethod === "BANK_TRANSFER" || o.paymentMethod === "ADVANCE") && o.status === "PENDING_PAYMENT" && (
        <section className="card grid gap-2 border-l-4 border-l-grain-500 p-5 text-sm">
          <h3 className="font-bold">{t("b2b.orderDetail.payByBank", { amount: rupees(o.paymentMethod === "ADVANCE" ? Math.max(0, o.advancePaise - o.amountPaidPaise) : balance, { decimals: true }) })}</h3>
          {o.paymentMethod === "ADVANCE" && <p className="text-ink-soft">{t("b2b.orderDetail.advanceNote", { amount: rupees(o.totalPaise - o.advancePaise, { decimals: true }) })}</p>}
          <p className="text-ink-soft">{rich(t("b2b.orderDetail.reference"), { number: <b className="font-mono text-ink">{o.number}</b> })}</p>
          <dl className="grid gap-1 sm:grid-cols-2">
            <div><dt className="text-xs text-ink-soft">{t("b2b.orderDetail.accountName")}</dt><dd className="font-semibold">{BANK.name}</dd></div>
            <div><dt className="text-xs text-ink-soft">{t("b2b.orderDetail.accountNumber")}</dt><dd className="font-mono">{BANK.account}</dd></div>
            <div><dt className="text-xs text-ink-soft">{t("b2b.orderDetail.ifsc")}</dt><dd className="font-mono">{BANK.ifsc}</dd></div>
            <div><dt className="text-xs text-ink-soft">{t("b2b.orderDetail.bank")}</dt><dd>{BANK.bank}</dd></div>
          </dl>
        </section>
      )}

      {o.paymentMethod === "ADVANCE" && o.status !== "PENDING_PAYMENT" && balance > 0 && o.dueDate && (
        <p className="card border-l-4 border-l-grain-500 p-4 text-sm">{t("b2b.orderDetail.advanceBalanceDue", { amount: rupees(balance, { decimals: true }), date: formatDate(o.dueDate, locale) })}</p>
      )}
      <section className="card grid gap-4 p-5">
        <OrderTimeline status={o.status} events={o.events} />
        {o.awb && <p className="text-sm">{o.courier} · {t("b2b.orderDetail.tracking")} <span className="font-mono">{o.awb}</span>{o.ewayBillNo && <> · {t("b2b.orderDetail.eway")} <span className="font-mono">{o.ewayBillNo}</span></>}</p>}
        {o.status === "PENDING_PAYMENT" && o.paymentMethod === "ONLINE" && <Link href={`/pay/${o.number}`} className="btn-primary justify-self-start">{t("b2b.orderDetail.completePayment")}</Link>}
      </section>

      <section className="card overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft"><tr><th className="px-4 py-3">{t("b2b.orderDetail.item")}</th><th className="text-right">{t("b2b.orderDetail.units")}</th><th className="text-right">{t("b2b.orderDetail.rate")}</th><th className="px-4 text-right">{t("b2b.orderDetail.amount")}</th></tr></thead>
          <tbody className="tnum divide-y divide-line">
            {o.items.map((i) => (
              <tr key={i.id}><td className="px-4 py-2.5 font-sans">{i.productName}<span className="block text-xs text-ink-faint">{i.variantLabel} · {i.sku}</span></td><td className="text-right">{i.qty}</td><td className="text-right">{rupees(i.unitPaise, { decimals: true })}</td><td className="px-4 text-right">{rupees(i.linePaise)}</td></tr>
            ))}
          </tbody>
        </table>
        <dl className="tnum grid gap-1 border-t border-line p-4 text-sm sm:ml-auto sm:max-w-xs">
          <div className="flex justify-between"><dt>{t("b2b.orderDetail.goods")}</dt><dd>{rupees(o.subtotalPaise)}</dd></div>
          <div className="flex justify-between"><dt>{t("b2b.orderDetail.freight")}</dt><dd>{o.shippingPaise ? rupees(o.shippingPaise) : t("common.free")}</dd></div>
          <div className="flex justify-between font-bold"><dt>{t("common.total")}</dt><dd>{rupees(o.totalPaise)}</dd></div>
          <div className="flex justify-between"><dt>{t("b2b.orderDetail.paid")}</dt><dd>{rupees(o.amountPaidPaise)}</dd></div>
          {balance > 0 && !["CANCELLED", "REFUNDED"].includes(o.status) && <div className="flex justify-between font-semibold"><dt>{o.dueDate ? t("b2b.orderDetail.balanceDue", { date: formatDate(o.dueDate, locale) }) : t("b2b.orderDetail.balance")}</dt><dd>{rupees(balance)}</dd></div>}
        </dl>
      </section>

      {o.payments.length > 0 && (
        <section className="card grid gap-2 p-5 text-sm">
          <h3 className="font-bold">{t("b2b.orderDetail.received")}</h3>
          {o.payments.map((p) => <p key={p.id} className="tnum">{t("b2b.orderDetail.paymentLine", { date: formatDate(p.receivedAt, locale), amount: rupees(p.amountPaise, { decimals: true }), method: p.method })} · <span className="font-mono text-xs">{p.reference}</span></p>)}
        </section>
      )}

      <div className="flex flex-wrap gap-3">
        {!["PENDING_PAYMENT", "CANCELLED"].includes(o.status) && <Link href={`/invoice/${o.number}`} target="_blank" className="btn-ghost">{t("b2b.orderDetail.invoice")}</Link>}
        <Link href={`/b2b?reorder=${o.number}`} className="btn-ghost">{t("b2b.orderDetail.reorder")}</Link>
        <Link href="/b2b" className="btn-primary">{t("b2b.orderDetail.newOrder")}</Link>
      </div>
    </div>
  );
}
