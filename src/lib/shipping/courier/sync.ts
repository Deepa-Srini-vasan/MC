import { db } from "@/lib/core/db";
import { changeOrderStatus } from "@/lib/orders/orders";
import { notify } from "@/lib/messaging/notify";
import { providerFor } from "@/lib/shipping/courier/index";
import { CourierError, courierErrorMessage, SHIPMENT_CODES, type ShipmentCode, type TrackEvent } from "@/lib/shipping/courier/types";

const ACTOR = "courier";
// Several "undelivered" scans within this window count as one failed attempt.
const SAME_ATTEMPT_MS = 6 * 3600_000;

export type SyncResult = { orderId: string; number: string; added: number; status: string; error?: string };

const eventKey = (code: string | null, status: string, at: Date) => `${code ?? `?${status}`}|${+at}`;

/**
 * Stores new courier scans for an order (deduped by milestone + time) and acts on them:
 * DELIVERED → order Delivered; NDR → open a failed-delivery case and WhatsApp the customer;
 * RTO_INITIATED / RTO_DELIVERED → order Returned to origin.
 */
export async function applyTrackingEvents(orderId: string, events: TrackEvent[]): Promise<SyncResult> {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { shipmentEvents: { select: { code: true, status: true, at: true } } } });
  if (!order) throw new CourierError("Order not found");
  const seen = new Set(order.shipmentEvents.map((e) => eventKey(e.code, e.status, e.at)));
  const fresh = events
    .filter((e) => e.code === null || (SHIPMENT_CODES as readonly string[]).includes(e.code))
    .filter((e) => {
      const k = eventKey(e.code, e.status, e.at);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => +a.at - +b.at);

  if (fresh.length) {
    await db.shipmentEvent.createMany({
      data: fresh.map((e) => ({ orderId, code: e.code, status: e.status.slice(0, 120), location: e.location?.slice(0, 120) ?? null, note: e.note?.slice(0, 300) ?? null, at: e.at })),
    });
  }

  let status = order.status;
  let ndrAt = order.ndrAt;
  let ndrAttempts = order.ndrAttempts;
  let ndrStatus = order.ndrStatus;
  let ndrReason = order.ndrReason;
  let rtoReason = order.rtoReason;
  let deliveredAt = order.deliveredAt;
  let newNdr: TrackEvent | null = null;
  const last = (code: ShipmentCode) => fresh.filter((e) => e.code === code).at(-1);

  for (const e of fresh) {
    if (e.code === "NDR" && (!ndrAt || +e.at - +ndrAt > SAME_ATTEMPT_MS)) {
      ndrAttempts += 1;
      ndrAt = e.at;
      ndrStatus = "OPEN";
      ndrReason = (e.note || e.status).slice(0, 200);
      newNdr = e;
    } else if (e.code === "OUT_FOR_DELIVERY" || e.code === "DELIVERED") {
      newNdr = null; // a later attempt supersedes the failed one
    }
  }

  const delivered = last("DELIVERED");
  const rto = last("RTO_DELIVERED") ?? last("RTO_INITIATED");

  if (delivered && status === "SHIPPED") {
    try {
      await changeOrderStatus(orderId, "DELIVERED", ACTOR, { note: `Delivered${delivered.location ? ` at ${delivered.location}` : ""} (courier scan)` });
      status = "DELIVERED";
    } catch (err) {
      console.error("courier sync: could not mark delivered", order.number, err);
    }
    deliveredAt = delivered.at;
    if (ndrStatus && ndrStatus !== "RESOLVED") ndrStatus = "RESOLVED";
  } else if (rto && status === "SHIPPED") {
    rtoReason = rtoReason || ndrReason || rto.note || rto.status;
    try {
      await changeOrderStatus(orderId, "RTO", ACTOR, { note: `Courier is returning the parcel: ${rtoReason}` });
      status = "RTO";
    } catch (err) {
      console.error("courier sync: could not mark RTO", order.number, err);
    }
    if (ndrStatus === "OPEN" || ndrStatus === "REATTEMPT") ndrStatus = "RESOLVED";
  }

  await db.order.update({
    where: { id: orderId },
    data: { lastTrackedAt: new Date(), ndrAt, ndrAttempts, ndrStatus, ndrReason, rtoReason, deliveredAt },
  });

  if (newNdr && status === "SHIPPED") {
    await db.orderEvent.create({ data: { orderId, status, actor: ACTOR, note: `Delivery attempt ${ndrAttempts} failed: ${ndrReason}` } });
    await notify(
      "WHATSAPP",
      order.shipPhone,
      "order_ndr",
      `We tried to deliver your Nutri Foodzee order ${order.number} but couldn't (${ndrReason}). Please reply with a convenient date and time for delivery, and any change to your address or phone number.`,
    );
  }
  return { orderId, number: order.number, added: fresh.length, status };
}

/** Pulls the latest scans for one order from its courier. Never throws for courier failures: returns `error`. */
export async function syncTracking(orderId: string): Promise<SyncResult> {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) return { orderId, number: "?", added: 0, status: "?", error: "Order not found" };
  const base = { orderId, number: order.number, added: 0, status: order.status };
  if (!order.awb) return { ...base, error: "No AWB on this order yet" };
  const provider = providerFor(order.shipProvider);
  if (!provider) return { ...base, error: "This shipment was entered by hand, so it can't be tracked automatically" };
  try {
    const events = await provider.track(order.awb, { shippedAt: order.shippedAt, city: order.shipCity });
    return await applyTrackingEvents(orderId, events);
  } catch (e) {
    console.error("courier tracking failed", order.number, e);
    return { ...base, error: courierErrorMessage(e) };
  }
}

/**
 * Refreshes every booked shipment that's still moving: shipped orders, and returns not yet back.
 * Skips orders tracked in the last `minAgeMinutes` minutes.
 */
export async function syncAllInTransit(opts: { minAgeMinutes?: number; limit?: number } = {}) {
  const cutoff = new Date(Date.now() - (opts.minAgeMinutes ?? 30) * 60_000);
  const orders = await db.order.findMany({
    where: {
      awb: { not: null },
      shipProvider: { not: null },
      OR: [{ status: "SHIPPED" }, { status: "RTO", shipmentEvents: { none: { code: "RTO_DELIVERED" } } }],
      AND: [{ OR: [{ lastTrackedAt: null }, { lastTrackedAt: { lt: cutoff } }] }],
    },
    orderBy: { lastTrackedAt: { sort: "asc", nulls: "first" } },
    select: { id: true },
    take: opts.limit ?? 100,
  });
  const results: SyncResult[] = [];
  for (const o of orders) results.push(await syncTracking(o.id));
  return {
    checked: results.length,
    updated: results.filter((r) => r.added > 0).length,
    delivered: results.filter((r) => r.status === "DELIVERED" && r.added > 0).length,
    failed: results.filter((r) => r.error).map((r) => `${r.number}: ${r.error}`),
  };
}
