import Link from "next/link";
import { PushOptIn } from "@/components/pwa/PushOptIn";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { readSession } from "@/lib/auth/auth";
import { guestOrderIds } from "@/lib/orders/guestOrders";
import { rupees } from "@/lib/core/money";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { OrderTimeline } from "@/components/OrderTimeline";
import { ShipmentTimeline } from "@/components/ShipmentTimeline";
import { ReorderButton } from "./ReorderButton";
import { ReturnList } from "./ReturnList";
import { returnEligibility } from "@/lib/orders/returns";
import { parseOffersApplied } from "@/lib/marketing/offers";
import { orderBoxNames } from "@/lib/catalog/bundles";
import { TrackEvent } from "@/components/analytics/TrackEvent";
import { getT, getLocale } from "@/i18n/server";
import { formatDate, formatDateTime } from "@/i18n/format";
import { expectedDelivery } from "@/lib/shipping/deliveryEstimate";
import { checkPincode } from "@/lib/shipping/shipping";
import { shippingRuleFor } from "@/lib/shipping/shippingRules";
import { rich } from "../../account/rich";
import { getSettings } from "@/lib/core/settings";
import { addressChangeBlock, cancelBlock } from "@/lib/orders/orderSelfServiceRules";
import { refundable } from "@/app/admin/(panel)/orders/helpers";
import { ContactLine } from "./ContactLine";
import { LocalDeliveryNote } from "@/components/LocalDeliveryNote";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("order.meta.order"), robots: { index: false } };
}

export default async function OrderPage({ params, searchParams }: { params: Promise<{ number: string }>; searchParams: Promise<{ error?: string; done?: string }> }) {
  const { number } = await params;
  const { error, done } = await searchParams;
  const s = await readSession();
  if (!s) {
    // A guest who just paid: show the order on the Track page (src/lib/orders/guestOrders.ts); others log in.
    if ((await guestOrderIds()).length && (await db.order.count({ where: { number, id: { in: await guestOrderIds() } } }))) redirect(`/track?number=${encodeURIComponent(number)}`);
    redirect(`/login?next=/order/${number}`);
  }
  const order = await db.order.findFirst({
    where: { number, userId: s.uid },
    include: { items: { include: { variant: { select: { product: { select: { slug: true, isActive: true } } } } } }, events: { orderBy: { createdAt: "asc" } }, shipmentEvents: { orderBy: { at: "desc" }, take: 30 } },
  });
  if (!order) notFound();
  const [t, locale] = await Promise.all([getT(), getLocale()]);

  const justPlaced = ["CONFIRMED", "COD_CONFIRM"].includes(order.status) && Date.now() - +order.createdAt < 10 * 60_000;
  // Customer self-service before packing (src/lib/orders/orderSelfServiceRules.ts).
  const settings = await getSettings();
  const cancelWhy = cancelBlock(order, settings.customerCancelOn === 1);
  const canCancel = !cancelWhy;
  const canChangeAddress = !addressChangeBlock(order, settings.customerAddressChangeOn === 1);
  const doneText =
    done === "cancelled" ? t("order.self.done.CANCELLED") :
    done === "wallet_refunded" ? t("order.self.done.WALLET_REFUNDED", { amount: rupees(order.refundedPaise, { decimals: true }) }) :
    done === "refund_pending" ? t("order.self.done.REFUND_PENDING", { amount: rupees(refundable(order), { decimals: true }) }) :
    done === "address" ? t("order.self.addressDone") : null;
  const [returnElig, returnRequests] = await Promise.all([
    returnEligibility(order),
    db.returnRequest.findMany({ where: { orderId: order.id }, orderBy: { createdAt: "desc" }, include: { items: true } }),
  ]);
  const replacementIds = returnRequests.map((r) => r.replacementOrderId).filter((x): x is string => !!x);
  const replacementOrders = replacementIds.length ? await db.order.findMany({ where: { id: { in: replacementIds }, userId: s.uid }, select: { id: true, number: true } }) : [];
  const creditNotes = await db.creditNote.findMany({ where: { orderId: order.id }, orderBy: { createdAt: "asc" }, select: { id: true, number: true } });
  const isGift = order.giftWrap || !!order.giftMessage || !!order.giftFrom;
  const offers = parseOffersApplied(order.offersApplied).filter((o) => o.discountPaise > 0);
  const otherDiscount = order.discountPaise - order.offerDiscountPaise;
  const itemName = new Map(order.items.map((i) => [i.id, `${i.productName} · ${i.variantLabel}`]));
  const boxNames = await orderBoxNames(order);
  const boxKeys = [...new Set(order.items.map((i) => i.bundleKey).filter((k): k is string => !!k))];

  // Analytics purchase event: placed orders from the last week, sent once per order per browser (see TrackEvent onceKey).
  // "Expected by" from the pincode's delivery days (courier orders still on the way).
  const eta = expectedDelivery(order, order.deliveryMode === "LOCAL" ? null : order.express ? (await expressDaysFor(order.shipPincode, order.shipState)) : (await checkPincode(order.shipPincode)).etaDays);
  const countPurchase = ["COD_CONFIRM", "CONFIRMED", "PACKED", "SHIPPED", "DELIVERED"].includes(order.status) && Date.now() - +order.createdAt < 7 * 24 * 3_600_000;

  return (
    <div className="wrap grid max-w-3xl gap-6 py-10">
      {countPurchase && (
        <TrackEvent
          event="purchase"
          onceKey={`purchase_${order.number}`}
          transactionId={order.number}
          value={order.totalPaise / 100}
          shipping={order.shippingPaise / 100}
          tax={order.taxPaise / 100}
          items={order.items.map((i) => ({ item_id: i.variantId, item_name: i.productName, item_variant: i.variantLabel, price: i.isFreeGift ? 0 : i.unitPaise / 100, quantity: i.qty }))}
        />
      )}
      {justPlaced && (
        <div className="rounded-xl bg-leaf-700 p-6 text-white">
          <h1 className="text-2xl font-bold">{t("order.page.thanks")}</h1>
          <p className="mt-1 text-leaf-100">
            {order.status === "COD_CONFIRM"
              ? t("order.page.codSent")
              : t("order.page.confirmSent", { phone: order.shipPhone })}
          </p>
        </div>
      )}
      {!["DELIVERED", "CANCELLED", "REFUNDED"].includes(order.status) && <PushOptIn signedIn />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("order.page.order")}</span>
          <h2 className="text-2xl font-bold">{order.number}</h2>
          <p className="text-sm text-ink-soft">{t("order.page.placedOn", { date: formatDateTime(order.createdAt, locale) })}</p>
        </div>
        <span className="pill bg-leaf-100 px-3 py-1 text-sm text-leaf-800">{t.dyn(`order.status.${order.status}`, undefined, ORDER_STATUS_LABEL[order.status] ?? order.status)}</span>
      </div>

      <section className="card grid gap-4 p-5">
        {eta && <p className="rounded-lg bg-leaf-50 px-4 py-2.5 text-sm font-semibold text-leaf-800">{t("order.page.expectedBy", { date: formatDate(eta, locale) })}</p>}
        <OrderTimeline status={order.status} events={order.events} />
        <ShipmentTimeline courier={order.courier} awb={order.awb} trackingUrl={order.trackingUrl} events={order.shipmentEvents} />
        <LocalDeliveryNote order={order} showCode />
        {order.status === "PENDING_PAYMENT" && <Link href={`/pay/${order.number}`} className="btn-primary justify-self-start">{t("order.page.completePayment")}</Link>}
      </section>

      {doneText && <p className="rounded-2xl bg-leaf-50 px-4 py-3 text-sm font-semibold text-leaf-800" role="status">{doneText}</p>}
      {(cancelWhy === "PACKED" || cancelWhy === "BUSINESS") && (
        <section className="card grid gap-2 p-5 text-sm">
          <p>{cancelWhy === "PACKED" ? t("order.self.packedHelp") : t("order.self.businessHelp")}</p>
          <ContactLine />
        </section>
      )}
      {error === "return-cancel" && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{t("order.page.returnCancelError")}</p>}
      {error === "cancel" && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{t("order.page.cancelError")}</p>}

      <section className="card divide-y divide-line">
        {boxKeys.map((k) => (
          <div key={k} className="grid gap-1.5 p-4 text-sm">
            <p className="font-bold"><span aria-hidden>🎁 </span>{t("order.page.box", { name: boxNames.get(k) ?? "" })}</p>
            {order.items.filter((i) => i.bundleKey === k).map((i) => (
              <div key={i.id} className="flex justify-between gap-3 pl-6">
                <span className="min-w-0">{i.productName} <span className="text-ink-faint">· {i.variantLabel} × {i.qty}</span></span>
                <span className="tnum">{rupees(i.linePaise)}</span>
              </div>
            ))}
          </div>
        ))}
        {order.items.filter((i) => !i.bundleKey).map((i) => (
          <div key={i.id} className="flex justify-between gap-3 p-4 text-sm">
            <span className="min-w-0">{i.productName} <span className="text-ink-faint">· {i.variantLabel} × {i.qty}</span>{i.isFreeGift && <span className="pill ml-2 bg-grain-100 text-grain-700">{t("order.page.freeGift")}</span>}
              {/* The delivered message asks for a review: give a way to write one. */}
              {order.status === "DELIVERED" && i.variant?.product.isActive && <a href={`/p/${i.variant.product.slug}#reviews`} className="ml-2 whitespace-nowrap text-xs font-semibold text-leaf-700 underline">{t("order.page.writeReview")}</a>}
            </span>
            <span className="tnum">{i.isFreeGift ? "₹0" : rupees(i.linePaise)}</span>
          </div>
        ))}
        <dl className="grid gap-1.5 p-4 text-sm">
          <div className="flex justify-between"><dt>{t("common.subtotal")}</dt><dd className="tnum">{rupees(order.subtotalPaise)}</dd></div>
          {offers.map((o, n) => <div key={`${o.id}-${n}`} className="flex justify-between text-leaf-700"><dt>{o.type === "BOX" ? t("order.page.boxSaving", { name: o.label }) : t("order.page.offer", { label: o.label })}</dt><dd className="tnum">−{rupees(o.discountPaise)}</dd></div>)}
          {otherDiscount > 0 && <div className="flex justify-between text-leaf-700"><dt>{order.subscriptionId && !order.couponCode ? t("order.page.subDiscount") : order.couponCode ? t("order.page.discountCode", { code: order.couponCode }) : t("order.page.discount")}</dt><dd className="tnum">−{rupees(otherDiscount)}</dd></div>}
          {order.pointsValuePaise > 0 && <div className="flex justify-between text-leaf-700"><dt>{t("order.page.clubPoints", { count: order.pointsRedeemed })}</dt><dd className="tnum">−{rupees(order.pointsValuePaise)}</dd></div>}
          <div className="flex justify-between"><dt>{order.deliveryMode === "LOCAL" ? t("checkout.summary.localDelivery") : t("order.page.shipping")}</dt><dd className="tnum">{order.shippingPaise ? rupees(order.shippingPaise) : t("common.free")}</dd></div>
          {order.codFeePaise > 0 && <div className="flex justify-between"><dt>{t("order.page.codFee")}</dt><dd className="tnum">{rupees(order.codFeePaise)}</dd></div>}
          {order.giftWrap && <div className="flex justify-between"><dt>{t("order.page.giftWrap")}</dt><dd className="tnum">{order.giftWrapPaise ? rupees(order.giftWrapPaise) : t("common.free")}</dd></div>}
          <div className="flex justify-between border-t border-line pt-2 font-bold"><dt>{t("common.total")}</dt><dd className="tnum">{rupees(order.totalPaise)}</dd></div>
          {order.walletPaise > 0 && order.paymentMethod !== "WALLET" && order.status !== "CANCELLED" && order.paymentStatus !== "PAID" && (
            <>
              <div className="flex justify-between text-sm text-leaf-700"><dt>{t("order.page.paidFromWallet")}</dt><dd className="tnum">−{rupees(order.walletPaise, { decimals: true })}</dd></div>
              {!(order.paymentMethod === "COD" && order.codAdvancePaid) && (
                <div className="flex justify-between font-semibold"><dt>{order.paymentMethod === "COD" ? t("order.page.payOnDelivery") : t("order.page.toPayOnline")}</dt><dd className="tnum">{rupees(order.totalPaise - order.walletPaise, { decimals: true })}</dd></div>
              )}
            </>
          )}
          {order.paymentMethod === "COD" && order.codAdvancePaid && order.amountPaidPaise > 0 && order.paymentStatus !== "PAID" && (
            <>
              <div className="flex justify-between text-sm"><dt>{t("order.page.advancePaid")}</dt><dd className="tnum">−{rupees(order.amountPaidPaise - order.walletPaise)}</dd></div>
              <div className="flex justify-between font-semibold"><dt>{t("order.page.payOnDelivery")}</dt><dd className="tnum">{rupees(order.totalPaise - order.amountPaidPaise)}</dd></div>
            </>
          )}
          <p className="text-xs text-ink-faint">{order.paymentMethod === "COD" ? t("order.page.cod") : order.paymentMethod === "WALLET" ? t("order.page.walletPaid") : t("order.page.paidOnline")}{order.walletPaise > 0 && order.paymentMethod !== "WALLET" ? ` ${t("order.page.fromWallet", { amount: rupees(order.walletPaise, { decimals: true }) })}` : ""} · {t("order.page.inclGst", { amount: rupees(order.taxPaise, { decimals: true }) })}</p>
        </dl>
      </section>

      {isGift && (
        <section className="card grid gap-2 p-5 text-sm" aria-labelledby="gift-h">
          <h3 id="gift-h" className="font-bold"><span aria-hidden>🎁 </span>{t("order.page.giftTitle")}</h3>
          <p className="text-ink-soft">{order.giftWrap ? t("order.page.giftWrapped") : t("order.page.giftCard")}</p>
          {order.giftMessage && <blockquote className="whitespace-pre-line rounded-lg bg-grain-50 px-4 py-3 italic">“{order.giftMessage}”</blockquote>}
          {order.giftFrom && <p>{rich(t("order.page.giftFrom"), { name: <b>{order.giftFrom}</b> })}</p>}
        </section>
      )}

      {!["DELIVERED", "CANCELLED", "REFUNDED", "RTO"].includes(order.status) && (
      <section className="card grid gap-2 p-5 text-sm" aria-labelledby="track-h">
        <h3 id="track-h" className="font-bold">{t("order.page.trackTitle")}</h3>
        <p className="text-ink-soft">
          {rich(t("order.page.trackText"), { number: <b className="tnum text-ink">{order.number}</b> })}
        </p>
        <Link href={`/track?number=${encodeURIComponent(order.number)}`} className="justify-self-start font-semibold text-leaf-700 underline">{t("order.page.trackLink")}</Link>
      </section>
      )}

      <ReturnList
        requests={returnRequests.map((r) => ({
          ...r,
          replacementOrder: replacementOrders.find((o) => o.id === r.replacementOrderId) ?? null,
          items: r.items.map((i) => ({ qty: i.qty, name: itemName.get(i.orderItemId) ?? t("order.page.item") })),
        }))}
      />

      <section className="card grid gap-1 p-5 text-sm">
        <h3 className="mb-1 font-bold">{t("order.page.deliveringTo")}</h3>
        <p className="break-words">{order.shipName} · {order.shipPhone}</p>
        <p className="break-words text-ink-soft">{order.shipLine1}{order.shipLine2 ? `, ${order.shipLine2}` : ""}, {order.shipCity}, {order.shipState} {order.shipPincode}</p>
        {order.addressChangedAt && <p className="text-xs text-ink-faint">{t("order.self.changedByYou")}</p>}
        {canChangeAddress && <Link href={`/order/${order.number}/address`} className="mt-1 justify-self-start font-semibold text-leaf-700 underline">{t("order.self.changeAddress")}</Link>}
      </section>

      <div className="flex flex-wrap gap-3">
        {!["PENDING_PAYMENT", "CANCELLED"].includes(order.status) && <Link href={`/invoice/${order.number}`} className="btn-ghost" target="_blank">{t("order.page.invoice")}</Link>}
        {creditNotes.map((c) => <Link key={c.id} href={`/invoice/credit-note/${c.id}`} className="btn-ghost" target="_blank">{t("order.page.creditNote", { number: c.number })}</Link>)}
        {returnElig.ok && <Link href={`/order/${order.number}/return`} className="btn-primary">{t("order.page.returnItems")}</Link>}
        <ReorderButton number={order.number} />
        {canCancel && <Link href={`/order/${order.number}/cancel`} className="btn-ghost text-red-700">{t("order.page.cancelOrder")}</Link>}
        <Link href="/account" className="btn-ghost">{t("order.page.allOrders")}</Link>
      </div>
    </div>
  );
}

/** Express delivery days from the address's shipping rule (null when the rule no longer says). */
async function expressDaysFor(pincode: string, state: string) {
  return (await shippingRuleFor(pincode, state))?.expressEtaDays ?? null;
}
