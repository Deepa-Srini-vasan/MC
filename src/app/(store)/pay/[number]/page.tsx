import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { ownOrderWhere } from "@/lib/orders/guestOrders";
import { configuredGateways, testPaymentsEnabled } from "@/lib/payments/payments";
import { gatewayOrder, shownGateways } from "@/lib/payments/gatewayRules";
import { getSettings } from "@/lib/core/settings";
import { rupees } from "@/lib/core/money";
import { PayClient } from "./PayClient";
import { rich } from "@/components/cartText";
import { gatewayChargePaise, isAdvanceDue } from "@/lib/orders/codRisk";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("checkout.pay.metaTitle"), robots: { index: false } };
}

export default async function PayPage({ params, searchParams }: { params: Promise<{ number: string }>; searchParams: Promise<{ retry?: string }> }) {
  const { number } = await params;
  const { retry } = await searchParams;
  // The customer's own order, or one this browser placed as a guest (src/lib/orders/guestOrders.ts).
  const where = await ownOrderWhere(number);
  if (!where) redirect(`/login?next=/pay/${number}`);
  const order = await db.order.findFirst({ where });
  if (!order) notFound();
  if (order.status !== "PENDING_PAYMENT") redirect(`/order/${number}`);
  // Partial COD: only the advance is charged here; the rest is paid in cash on delivery.
  const advance = isAdvanceDue(order);
  const amount = gatewayChargePaise(order);
  const t = await getT();
  const settings = await getSettings();
  // Gateways with keys, the preferred one first (Settings → Payment gateway).
  const ordered = gatewayOrder(configuredGateways(), settings.paymentGateway);
  const shown = shownGateways(ordered, settings.paymentGatewayChoice === 1);
  const b = (s: string) => <b className="tnum">{s}</b>;
  return (
    <div className="wrap grid place-items-center py-16">
      <div className="card grid w-full max-w-md gap-5 p-6">
        <div className="grid gap-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("checkout.pay.order", { number: order.number })}</span>
          <h1 className="text-2xl font-bold">{advance ? t("checkout.pay.titleAdvance") : t("checkout.pay.title")}</h1>
          <p className="tnum text-3xl font-bold text-leaf-800">{rupees(amount)}</p>
          {!advance && order.walletPaise > 0 && (
            <p className="text-sm text-ink-soft">{rich(t("checkout.pay.walletNote"), { total: rupees(order.totalPaise), wallet: b(rupees(order.walletPaise)) })}</p>
          )}
          {advance && (
            <div className="mt-2 grid gap-1 rounded-lg bg-leaf-50 px-3 py-2 text-sm">
              <p>{rich(t(order.walletPaise > 0 ? "checkout.pay.advanceSplitWallet" : "checkout.pay.advanceSplit"), { now: b(rupees(amount)), later: b(rupees(order.totalPaise - order.walletPaise - amount)), total: rupees(order.totalPaise), wallet: rupees(order.walletPaise) })}</p>
              <p className="text-xs text-ink-soft">{t("api.cod_advance")} {t("checkout.pay.advanceNote")}</p>
            </div>
          )}
        </div>
        <PayClient
          number={order.number} amountLabel={rupees(amount)} gateways={shown} fallbacks={ordered}
          mode={ordered.length ? "gateway" : testPaymentsEnabled() ? "test" : "none"}
          notice={retry === "unpaid" ? t("checkout.pay.retryUnpaid") : retry === "error" ? t("checkout.pay.retryError") : null}
        />
        <p className="text-xs text-ink-faint">{t("checkout.pay.reserved")}</p>
      </div>
    </div>
  );
}
