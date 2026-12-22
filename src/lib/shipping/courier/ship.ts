import { db } from "@/lib/core/db";
import { changeOrderStatus, NEXT_STATUSES, shortDatedForOrder } from "@/lib/orders/orders";
import { shortShelfLifeMessage } from "@/lib/catalog/shelfLifeRules";
import { manualTrackingUrl } from "@/lib/shipping/courier/manualCouriers";
import { notify } from "@/lib/messaging/notify";
import { courierOptionsForOrder, createShipmentForOrder, loadCourierOrder, providerFor } from "@/lib/shipping/courier/index";
import { pickCourier } from "@/lib/shipping/courierChoice";
import { courierChoiceContext } from "@/lib/shipping/courierStats";
import { CourierError, PROVIDER_LABEL, type BookedShipment, type NdrActionOptions } from "@/lib/shipping/courier/types";

/**
 * Ships an order: books the courier (unless a courier + AWB were typed in by hand), moves the order to
 * SHIPPED and stores the shipment details. If the status change fails after booking, the booking is
 * cancelled again so no orphan parcel is left with the courier.
 */
export async function shipOrder(
  orderId: string,
  actor: string,
  opts: { note?: string; courier?: string; awb?: string; courierId?: string | null; courierReason?: string } = {},
): Promise<BookedShipment | { provider: null; courier: string; awb: string; shipmentId: null; trackingUrl: string | null }> {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new CourierError("Order not found");
  if (order.deliveryMode === "LOCAL") throw new CourierError(`Order ${order.number} goes with our own delivery team: send it out from Orders → Local deliveries.`);
  if (!NEXT_STATUSES[order.status]?.includes("SHIPPED")) throw new CourierError(`Order ${order.number} can't be shipped yet: only packed orders can be booked.`);
  if (order.needsEwayBill && !order.ewayBillNo) throw new CourierError(`Order ${order.number} needs an e-way bill number before it can ship.`);
  if (order.awb) throw new CourierError(`Order ${order.number} already has AWB ${order.awb}.`);
  // Minimum shelf life at dispatch: refuse before booking a courier (changeOrderStatus checks again).
  const short = await shortDatedForOrder(db, orderId);
  if (short) throw new CourierError(shortShelfLifeMessage(order.number, short.batches, short.minDays));

  const resetNdr = { ndrStatus: null, ndrReason: null, ndrAttempts: 0, ndrAt: null, rtoReason: null, deliveredAt: null, lastTrackedAt: null };

  if (opts.courier && opts.awb) {
    await changeOrderStatus(orderId, "SHIPPED", actor, { note: opts.note, courier: opts.courier, awb: opts.awb });
    // Booked outside the store (e.g. The Professional Couriers, which has no API): link customers to the courier's tracking page.
    const trackingUrl = manualTrackingUrl(opts.courier);
    await db.order.update({ where: { id: orderId }, data: { shipProvider: null, shipmentId: null, trackingUrl, shippedAt: new Date(), ...resetNdr } });
    return { provider: null, courier: opts.courier, awb: opts.awb, shipmentId: null, trackingUrl };
  }

  // Which courier company: the one staff picked on Compare couriers, else the store's rule (src/lib/shipping/courierChoice.ts).
  const loaded = await loadCourierOrder(orderId);
  let courierId = opts.courierId ?? null;
  let why = opts.courierReason ?? (courierId ? "picked by staff" : null);
  if (!courierId) {
    try {
      const choice = pickCourier(await courierOptionsForOrder(orderId, loaded), await courierChoiceContext(loaded.paymentMethod === "COD"));
      courierId = choice.option?.id ?? null;
      why = choice.option ? choice.reason : null;
    } catch (e) {
      // The price list is a nice-to-have: if it fails, the courier company picks, as before.
      console.error("[courier options]", e);
      why = null;
    }
  }
  const booked = await createShipmentForOrder(orderId, courierId, loaded);
  try {
    const via = `Booked with ${booked.courier} via ${PROVIDER_LABEL[booked.provider] ?? booked.provider}${why ? ` (${why})` : ""}`;
    await changeOrderStatus(orderId, "SHIPPED", actor, {
      note: opts.note ? `${opts.note}. ${via}` : via,
      courier: booked.courier,
      awb: booked.awb,
    });
  } catch (e) {
    await providerFor(booked.provider)?.cancelShipment(booked.awb).catch((err) => console.error("Could not cancel orphan shipment", booked.awb, err));
    throw e;
  }
  await db.order.update({
    where: { id: orderId },
    data: { shipProvider: booked.provider, shipmentId: booked.shipmentId, trackingUrl: booked.trackingUrl, shippedAt: new Date(), ...resetNdr },
  });
  return booked;
}

/** True once the courier has the parcel (any scan from pickup onwards). */
export async function pickedUp(orderId: string) {
  return (await db.shipmentEvent.count({ where: { orderId, code: { not: null } } })) > 0;
}

/**
 * Cancels a booked shipment before pickup and puts the order back to PACKED so it can be re-booked.
 * Stock stays reserved (PACKED and SHIPPED both hold it), so no stock moves are needed.
 */
export async function cancelOrderShipment(orderId: string, actor: string) {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new CourierError("Order not found");
  if (order.status !== "SHIPPED" || !order.awb) throw new CourierError("Only a shipped order with an AWB can have its shipment cancelled");
  if (await pickedUp(orderId)) throw new CourierError("The courier has already picked this parcel up, so the shipment can't be cancelled. Ask for return to origin instead.");
  const provider = providerFor(order.shipProvider);
  if (provider) await provider.cancelShipment(order.awb);
  const res = await db.order.updateMany({
    where: { id: orderId, status: "SHIPPED", awb: order.awb },
    data: {
      status: "PACKED",
      courier: null,
      awb: null,
      shipProvider: null,
      shipmentId: null,
      trackingUrl: null,
      shippedAt: null,
      lastTrackedAt: null,
      ndrStatus: null,
      ndrReason: null,
      ndrAttempts: 0,
      ndrAt: null,
    },
  });
  if (res.count !== 1) throw new CourierError("The order changed while cancelling. Reload and check it.");
  await db.shipmentEvent.deleteMany({ where: { orderId } });
  await db.orderEvent.create({
    data: { orderId, status: "PACKED", actor, note: `Shipment cancelled${provider ? ` with ${order.courier}` : ""} (AWB ${order.awb}). Back to packed.` },
  });
  return order;
}

async function ndrOrder(orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new CourierError("Order not found");
  if (order.status !== "SHIPPED" || !order.awb) throw new CourierError("This order isn't out with a courier");
  if (!["OPEN", "REATTEMPT"].includes(order.ndrStatus ?? "")) throw new CourierError("There's no failed delivery waiting for an instruction on this order");
  const provider = providerFor(order.shipProvider);
  if (!provider) throw new CourierError("This shipment was entered by hand. Give the instruction to the courier directly.");
  return { order, provider, awb: order.awb };
}

/** Tells the courier to try delivering again. */
export async function requestReattempt(orderId: string, actor: string, opts: NdrActionOptions) {
  const { order, provider, awb } = await ndrOrder(orderId);
  await provider.ndrAction(awb, "REATTEMPT", opts);
  const when = opts.date ? opts.date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) : null;
  const detail = [when && `on ${when}`, opts.phone && `phone ${opts.phone}`, opts.address && `address note: ${opts.address}`, opts.note].filter(Boolean).join(" · ");
  await db.order.update({
    where: { id: orderId },
    data: { ndrStatus: "REATTEMPT", events: { create: { status: order.status, actor, note: `Asked courier to re-attempt delivery${detail ? ` (${detail})` : ""}` } } },
  });
  await notify("WHATSAPP", order.shipPhone, "order_ndr_reattempt", `We've asked the courier to deliver your Nutri Foodzee order ${order.number} again${when ? ` on ${when}` : " on the next working day"}. Please keep your phone handy.`);
  return { order, detail };
}

/** Tells the courier to send the parcel back to us. The order moves to RTO when the courier confirms. */
export async function requestReturnToOrigin(orderId: string, actor: string, reason: string) {
  const { order, provider, awb } = await ndrOrder(orderId);
  await provider.ndrAction(awb, "RTO", { note: reason });
  const rtoReason = reason || order.ndrReason || "Return requested after failed delivery";
  await db.order.update({
    where: { id: orderId },
    data: { ndrStatus: "RTO_REQUESTED", rtoReason, events: { create: { status: order.status, actor, note: `Asked courier to return the parcel: ${rtoReason}` } } },
  });
  return { order, rtoReason };
}

/**
 * The returned parcel is back on our shelf. RTO → CANCELLED puts the stock back (CANCELLED is the
 * stock-releasing status); for prepaid orders changeOrderStatus marks the payment REFUND_PENDING so
 * the refund is recorded from the order page (CANCELLED → REFUNDED). COD payment becomes NOT_DUE.
 */
export async function markReturnedToStock(orderId: string, actor: string, note?: string) {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new CourierError("Order not found");
  if (order.status !== "RTO") throw new CourierError("Only orders returning to origin can be marked received back");
  const updated = await changeOrderStatus(orderId, "CANCELLED", actor, { note: `Returned parcel received back at warehouse${note ? ` · ${note}` : ""}. Stock released.` });
  await db.order.update({ where: { id: orderId }, data: { ndrStatus: order.ndrStatus ? "RESOLVED" : null } });
  return updated;
}
