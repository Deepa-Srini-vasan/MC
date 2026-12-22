import Link from "next/link";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { requireApprovedBusiness, creditPosition, B2B_PAYMENT_LABEL, orderBalance } from "@/lib/b2b/b2b";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("b2b.meta.orders") };
}

const PAY_LABEL: Record<string, string> = {
  PAID: "Paid", PENDING: "Awaiting payment", CREDIT_DUE: "Due", PART_PAID: "Part paid", NOT_DUE: "Not due", REFUND_PENDING: "Refund pending", REFUNDED: "Refunded", FAILED: "Failed",
};

export default async function B2BOrders() {
  const b = await requireApprovedBusiness();
  const [orders, pos] = await Promise.all([
    db.order.findMany({ where: { businessId: b.id }, orderBy: { createdAt: "desc" }, include: { user: { select: { name: true, phone: true } }, creditNotes: { select: { totalPaise: true } } } }),
    creditPosition(b),
  ]);
  const now = new Date();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  return (
    <div className="grid gap-6">
      <div className="flex justify-end"><a href="/b2b/statement" className="btn-ghost text-sm" download>{t("b2b.orders.downloadStatement")}</a></div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label={t("b2b.orders.outstanding")} value={rupees(pos.outstandingPaise)} sub={b.creditDays ? t("b2b.orders.creditLimit", { amount: rupees(b.creditLimitPaise) }) : t("b2b.orders.prepaid")} />
        <Tile label={t("b2b.orders.overdue")} value={rupees(pos.overduePaise)} sub={pos.overduePaise ? t("b2b.orders.arrange") : t("b2b.orders.nothingOverdue")} warn={pos.overduePaise > 0} />
        <Tile label={t("b2b.orders.available")} value={rupees(pos.availablePaise)} sub={b.creditDays ? t("b2b.orders.terms", { count: b.creditDays }) : t("b2b.orders.askCredit")} />
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm lg:min-w-[760px]">
          <thead className="border-b border-line text-left text-xs uppercase text-ink-soft">
            <tr><th className="px-4 py-3">{t("b2b.orders.colOrder")}</th><th>{t("b2b.orders.colDate")}</th><th className="hidden lg:table-cell">{t("b2b.orders.colPo")}</th><th>{t("b2b.orders.colStatus")}</th><th>{t("b2b.orders.colPayment")}</th><th>{t("b2b.orders.colDue")}</th><th className="text-right">{t("b2b.orders.colTotal")}</th><th className="px-4 text-right">{t("b2b.orders.colBalance")}</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {orders.map((o) => {
              const balance = ["CANCELLED", "REFUNDED"].includes(o.status) ? 0 : orderBalance(o);
              const overdue = o.dueDate && o.dueDate < now && balance > 0;
              return (
                <tr key={o.id}>
                  <td className="px-4 py-3"><Link href={`/b2b/orders/${o.number}`} className="font-semibold text-leaf-700 hover:underline">{o.number}</Link>
                    {/* Below laptop width the PO sits under the order number instead of its own column. */}
                    <span className="block text-xs text-ink-faint lg:hidden">{o.poNumber ?? "—"} · {t("b2b.orders.by", { name: o.user.name ?? o.user.phone })}</span></td>
                  <td>{formatDate(o.createdAt, locale)}</td>
                  <td className="hidden text-xs lg:table-cell">{o.poNumber ?? "—"}<span className="block text-ink-faint">{t("b2b.orders.by", { name: o.user.name ?? o.user.phone })}</span></td>
                  <td><span className="pill bg-leaf-100 text-leaf-800">{t.dyn(`order.status.${o.status}`, undefined, ORDER_STATUS_LABEL[o.status] ?? o.status)}</span></td>
                  <td className="text-xs">{t.dyn(`b2b.payment.${o.paymentMethod}`, undefined, B2B_PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod)}<span className="block text-ink-faint">{t.dyn(`order.payStatus.${o.paymentStatus}`, undefined, PAY_LABEL[o.paymentStatus] ?? o.paymentStatus)}</span></td>
                  <td className={overdue ? "font-semibold text-red-700" : ""}>{o.dueDate ? formatDate(o.dueDate, locale) : "—"}</td>
                  <td className="tnum text-right">{rupees(o.totalPaise)}</td>
                  <td className="tnum px-4 text-right font-semibold">{balance > 0 ? rupees(balance) : "—"}</td>
                </tr>
              );
            })}
            {orders.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-ink-soft">{t("b2b.orders.none")} <Link href="/b2b" className="text-leaf-700 underline">{t("b2b.orders.first")}</Link></td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Tile({ label, value, sub, warn }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className={`card grid gap-1 p-5 ${warn ? "border-l-4 border-l-red-600" : ""}`}>
      <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{label}</span>
      <span className={`tnum text-2xl font-bold ${warn ? "text-red-700" : ""}`}>{value}</span>
      <span className="text-xs text-ink-faint">{sub}</span>
    </div>
  );
}
