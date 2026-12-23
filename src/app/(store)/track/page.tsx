import type { Metadata } from "next";
import { TRACK_COOKIE } from "@/lib/core/cookieList";
import { db } from "@/lib/core/db";
import { cookies } from "next/headers";
import { trackOrder } from "./actions";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { TrackOrderList } from "@/components/TrackOrderList";
import { currentUser } from "@/lib/auth/auth";
import { LiveTracking } from "@/components/LiveTracking";
import { ShipmentTimeline } from "@/components/ShipmentTimeline";
import { getT } from "@/i18n/server";
import { LocalDeliveryNote } from "@/components/LocalDeliveryNote";
import { orderEta } from "@/lib/shipping/orderEta";
import { guestOrderIds } from "@/lib/orders/guestOrders";
import Link from "next/link";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("order.meta.track") };
}

export default async function TrackPage({ searchParams }: { searchParams: Promise<{ number?: string; miss?: string }> }) {
  const sp = await searchParams;
  const t = await getT();
  const number = sp.number?.trim().toUpperCase();
  // The form posts to a server action that checks the mobile and sets this cookie, so the phone stays out of the URL.
  const trackedId = (await cookies()).get(TRACK_COOKIE)?.value;
  // Orders this browser placed as a guest show without typing the mobile (src/lib/orders/guestOrders.ts).
  const guestIds = await guestOrderIds();
  const ids = [...(trackedId ? [trackedId] : []), ...guestIds];
  // Orders this visitor may see here: their own when logged in, plus the ones above.
  const user = await currentUser();
  const mine = { OR: [{ id: { in: ids } }, ...(user ? [{ userId: user.id }] : [])] };
  const order = number
    ? await db.order.findFirst({
      where: { ...mine, number },
      include: { events: { orderBy: { createdAt: "asc" } }, shipmentEvents: { orderBy: { at: "desc" }, take: 30 }, items: { select: { productName: true, qty: true } } } })
    : null;
  const others = await db.order.count({ where: { ...mine, ...(order ? { id: { not: order.id } } : {}) } });
  const list = order || !others
    ? []
    : await db.order.findMany({
      where: mine, orderBy: { createdAt: "desc" }, take: 10,
      include: {
        events: { orderBy: { createdAt: "asc" } },
        shipmentEvents: { orderBy: { at: "desc" }, take: 30 },
        items: { select: { id: true, productName: true, qty: true, variant: { select: { product: { select: { imageColor: true, imageUrl: true } } } } } },
      } });
  // Orders still on their way come first; each group stays newest first.
  const finished = (s: string) => ["DELIVERED", "CANCELLED", "RTO", "REFUNDED"].includes(s);
  list.sort((a, b) => Number(finished(a.status)) - Number(finished(b.status)));
  const missed = !!number && !order;
  const form = (
    <form action={trackOrder} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <div><label htmlFor="tn" className="label">{t("order.track.number")}</label><input id="tn" name="number" defaultValue={missed ? sp.number : undefined} className="input" placeholder="NFZ-100001" required /></div>
      <div><label htmlFor="tp" className="label">{t("order.track.mobile")}</label><input id="tp" name="phone" className="input" inputMode="numeric" autoComplete="tel-national" placeholder={t("order.track.mobilePlaceholder")} required autoFocus={missed} /></div>
      <button className="btn-primary">{t("order.track.track")}</button>
      {number && sp.miss && missed && <p className="text-sm text-red-700 sm:col-span-3" role="alert">{t("order.track.notFound")}</p>}
    </form>
  );
  return (
    <div className="wrap grid max-w-xl gap-6 py-12">
      <h1 className="text-3xl font-bold">{t("order.meta.track")}</h1>
      {order && others > 0 && <Link href="/track" className="justify-self-start font-semibold text-leaf-800 underline">← {t("order.track.all")}</Link>}
      {order && (
        <section className="card grid gap-4 p-5">
          <div className="flex flex-wrap justify-between gap-2"><b>{order.number}</b><span className="pill bg-leaf-100 text-leaf-800">{t.dyn(`order.status.${order.status}`, undefined, ORDER_STATUS_LABEL[order.status] ?? order.status)}</span></div>
          {!user && guestIds.includes(order.id) && !["PENDING_PAYMENT", "CANCELLED"].includes(order.status) && (
            <div className="grid gap-1 rounded-lg bg-leaf-50 px-3 py-2 text-sm" role="status">
              <p><b>{t("order.track.guestThanks", { number: order.number, phone: order.shipPhone })}</b></p>
              <p className="text-ink-soft">{t("order.track.guestManage")} <Link href={`/login?next=/order/${order.number}`} className="font-semibold text-leaf-800 underline">{t("order.track.guestLogin")}</Link></p>
            </div>
          )}
          <p className="break-words text-sm text-ink-soft">{order.items.map((i) => `${i.productName} × ${i.qty}`).join(", ")}</p>
          <LiveTracking order={order} eta={await orderEta(order)} />
          <ShipmentTimeline courier={order.courier} awb={order.awb} trackingUrl={order.trackingUrl} events={order.shipmentEvents} />
          {/* No delivery code here: only on the logged-in order page. */}
          <LocalDeliveryNote order={{ ...order, deliveryOtp: null }} showCode={false} />
          {user && order.userId === user.id && <Link href={`/order/${order.number}`} className="btn-ghost justify-self-start">{t("order.track.details")}</Link>}
        </section>
      )}
      {list.length > 0 && <TrackOrderList orders={list} />}
      {user && others > list.length && list.length > 0 && <Link href="/account/orders" className="justify-self-start font-semibold text-leaf-800 underline">{t("order.track.all")}</Link>}
      {order || list.length > 0 ? (
        <details className="card p-5" open={missed}>
          <summary className="cursor-pointer font-semibold">{t("order.track.byNumber")}</summary>
          <div className="mt-4">{form}</div>
        </details>
      ) : (
        <div className="card p-5">{form}</div>
      )}
      {!user && <p className="text-sm text-ink-soft"><Link href="/login?next=/track" className="font-semibold text-leaf-800 underline">{t("order.track.guestLogin")}</Link> {t("order.track.loginHint")}</p>}
    </div>
  );
}
