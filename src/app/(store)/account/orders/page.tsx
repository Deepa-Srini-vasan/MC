import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import { rupees } from "@/lib/core/money";
import { cancelBlock } from "@/lib/orders/orderSelfServiceRules";
import { getSettings } from "@/lib/core/settings";
import { RETURN_STATUS_LABEL, RETURN_TYPE_LABEL } from "@/lib/orders/returns";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { AccountIcon } from "@/lib/content/accountIcons";
import { AccountHeading } from "../AccountHeading";
import { OrderCard } from "../OrderCard";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("account.dash.myOrders"), robots: { index: false } };
}

/** My account → My orders: every order as a card, orders from the old website, and returns. */
export default async function MyOrdersPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=/account/orders");
  const [t, locale, settings, orders, legacyOrders, returns] = await Promise.all([
    getT(),
    getLocale(),
    getSettings(),
    db.order.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, include: { items: { select: { productName: true, qty: true } } } }),
    db.legacyOrder.findMany({ where: { userId: user.id }, orderBy: { placedAt: "desc" }, take: 50 }),
    db.returnRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10, include: { order: { select: { number: true } } } }),
  ]);
  return (
    <>
      <AccountHeading icon="orders" title={t("account.dash.myOrders")} />

      {orders.length === 0 && legacyOrders.length === 0 && (
        <div className="acct-panel grid justify-items-start gap-3"><p className="text-ink-soft">{t("account.dash.noOrders")}</p><Link href="/c/all" className="btn-primary">{t("account.dash.startShopping")}</Link></div>
      )}

      {orders.length > 0 && (
        <ul className="grid gap-4 xl:grid-cols-2">
          {orders.map((o) => <OrderCard key={o.id} o={o} canCancel={!cancelBlock(o, settings.customerCancelOn === 1)} />)}
        </ul>
      )}

      {legacyOrders.length > 0 && (
        <details className="acct-panel">
          <summary className="cursor-pointer font-semibold">{t("account.dash.oldOrders", { n: legacyOrders.length })}</summary>
          <ul className="mt-3 grid gap-2 text-sm">
            {legacyOrders.map((o) => (
              <li key={o.id} className="flex flex-wrap justify-between gap-2 border-t border-line pt-2">
                <span className="min-w-0"><b>{o.number}</b> <span className="text-xs text-ink-soft">· {formatDate(o.placedAt, locale)}{o.items ? ` · ${o.items}` : ""}</span></span>
                <span className="tnum font-semibold">{rupees(o.totalPaise)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {returns.length > 0 && (
        <section className="grid gap-4" aria-labelledby="returns-h">
          <h2 id="returns-h" className="acct-h2"><AccountIcon name="returns" className="h-7 w-7" />{t("account.dash.returnsTitle")}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {returns.map((r) => (
              <li key={r.id}>
                <Link href={`/order/${r.order.number}#returns`} className="flex h-full flex-wrap items-center justify-between gap-3 rounded-3xl bg-white p-4 ring-1 ring-line hover:ring-leaf-500">
                  <span className="grid min-w-0 gap-0.5">
                    <b>{r.number}</b>
                    <span className="text-xs text-ink-soft">{t("account.dash.returnMeta", { type: t.dyn(`order.returnType.${r.type}`, undefined, RETURN_TYPE_LABEL[r.type] ?? r.type), number: r.order.number, date: formatDate(r.createdAt, locale) })}</span>
                  </span>
                  <span className="pill bg-leaf-100 text-leaf-800">{t.dyn(`order.returnStatus.${r.status}`, undefined, RETURN_STATUS_LABEL[r.status] ?? r.status)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
