import type { Metadata } from "next";
import { TRACK_COOKIE } from "@/lib/core/cookieList";
import { db } from "@/lib/core/db";
import { cookies } from "next/headers";
import { trackOrder } from "./actions";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { OrderTimeline } from "@/components/OrderTimeline";
import { ShipmentTimeline } from "@/components/ShipmentTimeline";
import { getT } from "@/i18n/server";
import { LocalDeliveryNote } from "@/components/LocalDeliveryNote";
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
  const order = number && ids.length
    ? await db.order.findFirst({
      where: { id: { in: ids }, number },
      include: { events: { orderBy: { createdAt: "asc" } }, shipmentEvents: { orderBy: { at: "desc" }, take: 30 } } })
    : null;
  return (
    <div className="wrap grid max-w-xl gap-6 py-12">
      <h1 className="text-3xl font-bold">{t("order.meta.track")}</h1>
      <form action={trackOrder} className="card grid gap-3 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div><label htmlFor="tn" className="label">{t("order.track.number")}</label><input id="tn" name="number" defaultValue={sp.number} className="input" placeholder="NFZ-100001" required /></div>
        <div><label htmlFor="tp" className="label">{t("order.track.mobile")}</label><input id="tp" name="phone" className="input" inputMode="numeric" autoComplete="tel-national" placeholder={t("order.track.mobilePlaceholder")} required autoFocus={!!sp.number && !order} /></div>
        <button className="btn-primary">{t("order.track.track")}</button>
      </form>
      {number && sp.miss && !order && <p className="text-sm text-red-700">{t("order.track.notFound")}</p>}
      {order && (
        <section className="card grid gap-4 p-5">
          <div className="flex flex-wrap justify-between gap-2"><b>{order.number}</b><span className="pill bg-leaf-100 text-leaf-800">{t.dyn(`order.status.${order.status}`, undefined, ORDER_STATUS_LABEL[order.status] ?? order.status)}</span></div>
          {guestIds.includes(order.id) && !["PENDING_PAYMENT", "CANCELLED"].includes(order.status) && (
            <div className="grid gap-1 rounded-lg bg-leaf-50 px-3 py-2 text-sm" role="status">
              <p><b>{t("order.track.guestThanks", { number: order.number, phone: order.shipPhone })}</b></p>
              <p className="text-ink-soft">{t("order.track.guestManage")} <Link href={`/login?next=/order/${order.number}`} className="font-semibold text-leaf-800 underline">{t("order.track.guestLogin")}</Link></p>
            </div>
          )}
          <OrderTimeline status={order.status} events={order.events} />
          <ShipmentTimeline courier={order.courier} awb={order.awb} trackingUrl={order.trackingUrl} events={order.shipmentEvents} />
          {/* No delivery code here: only on the logged-in order page. */}
          <LocalDeliveryNote order={{ ...order, deliveryOtp: null }} showCode={false} />
        </section>
      )}
    </div>
  );
}
