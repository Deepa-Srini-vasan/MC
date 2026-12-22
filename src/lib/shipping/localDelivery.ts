import crypto from "node:crypto";
import type { Order } from "@prisma/client";
import { db } from "@/lib/core/db";
import { changeOrderStatus } from "@/lib/orders/orders";
import { notify } from "@/lib/messaging/notify";
import { deleteImage, saveImage } from "@/lib/content/uploads";
import { rupees } from "@/lib/core/money";
import { addDays, FAIL_REASON_LABEL, istParts, OTP_MAX_TRIES, otpFrom, otpMatches, slotLabel, type FailReason } from "@/lib/shipping/localSlots";
import { bookSlotTx, orderSlotLabel, OWN_DELIVERY } from "@/lib/shipping/localBooking";

export * from "@/lib/shipping/localBooking";

/**
 * Local delivery by the store's own riders: delivery area (LocalPincode), slot templates
 * (DeliverySlot), holidays, slot booking inside the order transaction, rider assignment, out for
 * delivery with a 4-digit code, proof of delivery (code or photo), failed attempts, rescheduling
 * and the riders' cash hand-over. Pure rules (IST dates, cut-offs, capacity, labels) live in
 * ./localSlots.ts. Staff actions call logActivity in src/app/admin/localDeliveryActions.ts.
 */

/** COD money the rider collects at the door (total less wallet money and any advance already paid). */
export const codToCollect = (o: Pick<Order, "paymentMethod" | "paymentStatus" | "totalPaise" | "amountPaidPaise">) =>
  o.paymentMethod === "COD" && o.paymentStatus !== "PAID" ? Math.max(0, o.totalPaise - o.amountPaidPaise) : 0;

/** Google Maps search link for the delivery address (opens the rider's maps app). */
export function mapsLink(o: Pick<Order, "shipLine1" | "shipLine2" | "shipCity" | "shipState" | "shipPincode">) {
  const q = [o.shipLine1, o.shipLine2, o.shipCity, o.shipState, o.shipPincode].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export async function riders() {
  return db.user.findMany({ where: { role: "DELIVERY", staffActive: true }, select: { id: true, name: true, phone: true }, orderBy: { name: "asc" } });
}

const riderName = (u: { name: string | null; phone: string } | null | undefined) => (u ? u.name || u.phone : "—");

/** Thrown for anything the person can fix; the message is safe to show. */
export class LocalDeliveryError extends Error {}

// ---------- Staff: assign, out for delivery, reschedule ----------

export async function assignRider(orderId: string, riderId: string | null, actor: string) {
  const o = await db.order.findUnique({ where: { id: orderId } });
  if (!o || o.deliveryMode !== "LOCAL") throw new LocalDeliveryError("Not a local delivery order");
  if (["DELIVERED", "CANCELLED", "REFUNDED", "RTO", "RETURN_REQUESTED"].includes(o.status)) throw new LocalDeliveryError(`${o.number} is ${o.status.toLowerCase()}`);
  const rider = riderId ? await db.user.findFirst({ where: { id: riderId, role: "DELIVERY", staffActive: true } }) : null;
  if (riderId && !rider) throw new LocalDeliveryError("Choose an active delivery rider");
  await db.order.update({
    where: { id: orderId },
    data: { riderId: rider?.id ?? null, events: { create: { status: o.status, actor, note: rider ? `Local delivery assigned to ${riderName(rider)}` : "Rider unassigned" } } },
  });
  return { order: o, rider };
}

/**
 * PACKED → SHIPPED with courier "Own delivery" (no AWB, no courier booking). Makes a new 4-digit
 * delivery code and sends it to the customer on WhatsApp. The code is never written to the order
 * history or activity log.
 */
export async function sendOutForDelivery(orderId: string, actor: string) {
  const o = await db.order.findUnique({ where: { id: orderId } });
  if (!o || o.deliveryMode !== "LOCAL") throw new LocalDeliveryError("Not a local delivery order");
  if (o.status !== "PACKED") throw new LocalDeliveryError(`${o.number} must be packed first (it is ${o.status.toLowerCase().replace(/_/g, " ")})`);
  if (!o.riderId) throw new LocalDeliveryError(`Assign a rider to ${o.number} first`);
  const rider = await db.user.findUnique({ where: { id: o.riderId }, select: { name: true, phone: true } });
  await changeOrderStatus(orderId, "SHIPPED", actor, { courier: OWN_DELIVERY, note: `Out for delivery with ${riderName(rider)}${o.slotDate ? ` · slot ${orderSlotLabel(o)}` : ""}`, onlyFrom: ["PACKED"] });
  const code = otpFrom(crypto.randomInt(0, 9000) / 9000);
  const now = new Date();
  await db.order.update({
    where: { id: orderId },
    data: { deliveryOtp: code, deliveryOtpTries: 0, outForDeliveryAt: now, shippedAt: now, shipProvider: null, awb: null, trackingUrl: null, needsReschedule: false },
  });
  await sendDeliveryCode(o.number, o.shipPhone, code);
  return o;
}

async function sendDeliveryCode(number: string, phone: string, code: string) {
  await notify("WHATSAPP", phone, "delivery_otp",
    `Your Nutri Foodzee order ${number} is out for delivery with our own team. Share this code with our delivery person: ${code}`,
    { orderNumber: number, code });
}

/** Sends the same delivery code again (customer lost the message). */
export async function resendDeliveryCode(orderId: string) {
  const o = await db.order.findUnique({ where: { id: orderId } });
  if (!o || o.deliveryMode !== "LOCAL" || o.status !== "SHIPPED" || !o.deliveryOtp) throw new LocalDeliveryError("This order has no delivery code to send");
  await sendDeliveryCode(o.number, o.shipPhone, o.deliveryOtp);
  return o;
}

/** Staff move a LOCAL order to another slot (after a missed delivery, or on the customer's request). */
export async function rescheduleLocal(orderId: string, sel: { date: string; slotId: string }, actor: string) {
  const o = await db.order.findUnique({ where: { id: orderId } });
  if (!o || o.deliveryMode !== "LOCAL") throw new LocalDeliveryError("Not a local delivery order");
  if (!["PENDING_PAYMENT", "COD_CONFIRM", "CONFIRMED", "PACKED", "SHIPPED"].includes(o.status)) throw new LocalDeliveryError(`${o.number} can't be rescheduled (${o.status.toLowerCase()})`);
  const updated = await db.$transaction(async (tx) => {
    const slot = await bookSlotTx(tx, sel, { excludeOrderId: o.id, staff: true });
    return tx.order.update({
      where: { id: o.id },
      data: { ...slot, needsReschedule: false, events: { create: { status: o.status, actor, note: `Delivery slot changed to ${slotLabel(slot.slotDate, slot.slotStartMin, slot.slotEndMin)}${o.slotDate ? ` (was ${orderSlotLabel(o)})` : ""}` } } },
    });
  });
  const label = orderSlotLabel(updated)!;
  await notify("WHATSAPP", o.shipPhone, "local_delivery_rescheduled", `Your Nutri Foodzee order ${o.number} will now be delivered by our own team on ${label}.`, { orderNumber: o.number, slot: label });
  return { order: updated, label };
}

// ---------- Rider: deliver (code or photo), failed attempt ----------

type Actor = { id: string; phone: string; name: string | null; role: string };
export type Collection = { via: "CASH" | "UPI" | null };

/** The order a rider may work on: out for delivery, LOCAL, and assigned to them (dispatchers may act on any). */
async function riderOrder(orderId: string, me: Actor, canDispatch: boolean) {
  const o = await db.order.findUnique({ where: { id: orderId } });
  if (!o || o.deliveryMode !== "LOCAL" || (!canDispatch && o.riderId !== me.id)) throw new LocalDeliveryError("This order isn't on your list");
  if (o.status !== "SHIPPED") throw new LocalDeliveryError(`${o.number} is not out for delivery`);
  return o;
}

async function completeDelivery(o: Order, me: Actor, method: "OTP" | "PHOTO", c: Collection, extra: { reason?: string | null; note?: string | null; photoFile?: string | null }) {
  const due = codToCollect(o);
  if (due > 0 && !c.via) throw new LocalDeliveryError(`Confirm that ${rupees(due, { decimals: true })} was collected (cash or UPI)`);
  const riderId = o.riderId ?? me.id;
  const how = method === "OTP" ? "customer's code checked" : "photo proof";
  await changeOrderStatus(o.id, "DELIVERED", me.phone, {
    note: `Delivered by ${riderName(me)} · ${how}${due > 0 ? ` · ${rupees(due, { decimals: true })} collected by ${c.via === "UPI" ? "UPI" : "cash"}` : ""}`,
    onlyFrom: ["SHIPPED"],
    ...(due > 0 ? { paymentRef: c.via === "UPI" ? "UPI to rider" : "Cash to rider" } : {}),
  });
  const now = new Date();
  await db.order.update({ where: { id: o.id }, data: { deliveredAt: now, deliveryOtp: null, needsReschedule: false } });
  return db.deliveryAttempt.create({
    data: {
      orderId: o.id, riderId, outcome: "DELIVERED", method, reason: extra.reason ?? null, note: extra.note?.trim().slice(0, 300) || null,
      photoFile: extra.photoFile ?? null, collectedPaise: due, collectedVia: due > 0 ? c.via : null, dayIst: istParts(now).ymd,
    },
  });
}

/**
 * Delivered on the customer's code. Every wrong code counts; after OTP_MAX_TRIES wrong codes the
 * rider must use photo proof (or staff resend the code and reset the count).
 */
export async function deliverWithCode(orderId: string, me: Actor, canDispatch: boolean, code: string, c: Collection) {
  const o = await riderOrder(orderId, me, canDispatch);
  if (!o.deliveryOtp) throw new LocalDeliveryError("This order has no delivery code. Use photo proof.");
  const claimed = await db.order.updateMany({ where: { id: o.id, status: "SHIPPED", deliveryOtpTries: { lt: OTP_MAX_TRIES } }, data: { deliveryOtpTries: { increment: 1 } } });
  if (claimed.count !== 1) throw new LocalDeliveryError("Too many wrong codes. Use photo proof instead, or ask the office to resend the code.");
  if (!otpMatches(o.deliveryOtp, code)) {
    const left = OTP_MAX_TRIES - o.deliveryOtpTries - 1;
    throw new LocalDeliveryError(left > 0 ? `That code is wrong. ${left} ${left === 1 ? "try" : "tries"} left.` : "That code is wrong. No tries left: use photo proof.");
  }
  return completeDelivery(o, me, "OTP", c, {});
}

/** Delivered without the code: a doorstep photo (checked like review photos, stored privately) and a reason. */
export async function deliverWithPhoto(orderId: string, me: Actor, canDispatch: boolean, photo: File, reason: string, c: Collection) {
  const o = await riderOrder(orderId, me, canDispatch);
  const why = reason.trim().slice(0, 200);
  if (why.length < 3) throw new LocalDeliveryError("Say why the customer couldn't give the code");
  if (!photo || photo.size === 0) throw new LocalDeliveryError("Take a photo of the parcel at the door");
  let saved: { fileName: string } | null = null;
  try {
    saved = await saveImage(photo);
  } catch (e) {
    throw new LocalDeliveryError(e instanceof Error ? e.message : "Could not save the photo");
  }
  try {
    return await completeDelivery(o, me, "PHOTO", c, { reason: why, photoFile: saved.fileName });
  } catch (e) {
    await deleteImage(saved.fileName).catch(() => {});
    throw e;
  }
}

/** Nobody home / refused / wrong address: the order stays out for delivery and waits for a new slot. */
export async function markFailedAttempt(orderId: string, me: Actor, canDispatch: boolean, reason: FailReason, note: string | null) {
  const o = await riderOrder(orderId, me, canDispatch);
  const clean = note?.trim().slice(0, 300) || null;
  const now = new Date();
  await db.$transaction([
    db.deliveryAttempt.create({ data: { orderId: o.id, riderId: o.riderId ?? me.id, outcome: "FAILED", reason, note: clean, dayIst: istParts(now).ymd } }),
    db.order.update({
      where: { id: o.id },
      data: {
        deliveryAttempts: { increment: 1 }, needsReschedule: true,
        events: { create: { status: o.status, actor: me.phone, note: `Delivery attempt failed: ${FAIL_REASON_LABEL[reason]}${clean ? ` · “${clean}”` : ""} (${riderName(me)})` } },
      },
    }),
  ]);
  await notify("WHATSAPP", o.shipPhone, "local_delivery_missed",
    `We missed you with your Nutri Foodzee order ${o.number} today. Reply to this message to pick a new delivery time.`, { orderNumber: o.number });
  return { ...o, deliveryAttempts: o.deliveryAttempts + 1 };
}

// ---------- Cash hand-over ----------

export type CashRow = { riderId: string; rider: string; day: string; cashPaise: number; upiPaise: number; orders: number; pendingCashPaise: number; pendingUpiPaise: number; handedOverAt: Date | null; handedOverBy: string | null };

/** COD collected per rider per day (last `days` days), cash and UPI apart, with what is not handed over yet. */
export async function riderCashSummary(days = 14): Promise<CashRow[]> {
  const from = addDays(istParts(new Date()).ymd, -days);
  const rows = await db.deliveryAttempt.findMany({ where: { outcome: "DELIVERED", collectedPaise: { gt: 0 }, dayIst: { gte: from } }, orderBy: { createdAt: "desc" } });
  const people = await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.riderId))] } }, select: { id: true, name: true, phone: true } });
  const out = new Map<string, CashRow>();
  for (const r of rows) {
    const k = `${r.riderId}|${r.dayIst}`;
    const p = people.find((u) => u.id === r.riderId);
    const row = out.get(k) ?? { riderId: r.riderId, rider: riderName(p), day: r.dayIst, cashPaise: 0, upiPaise: 0, orders: 0, pendingCashPaise: 0, pendingUpiPaise: 0, handedOverAt: null, handedOverBy: null };
    row.orders += 1;
    if (r.collectedVia === "UPI") row.upiPaise += r.collectedPaise; else row.cashPaise += r.collectedPaise;
    if (!r.handedOverAt) { if (r.collectedVia === "UPI") row.pendingUpiPaise += r.collectedPaise; else row.pendingCashPaise += r.collectedPaise; }
    else if (!row.handedOverAt || r.handedOverAt > row.handedOverAt) { row.handedOverAt = r.handedOverAt; row.handedOverBy = r.handedOverBy; }
    out.set(k, row);
  }
  return [...out.values()].sort((a, b) => b.day.localeCompare(a.day) || a.rider.localeCompare(b.rider));
}

/** Marks everything a rider collected on a day as handed over to the office. Returns the amounts. */
export async function markCashHandedOver(riderId: string, day: string, actor: string) {
  const rows = await db.deliveryAttempt.findMany({ where: { riderId, dayIst: day, outcome: "DELIVERED", collectedPaise: { gt: 0 }, handedOverAt: null } });
  if (!rows.length) throw new LocalDeliveryError("Nothing left to hand over for that day");
  await db.deliveryAttempt.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { handedOverAt: new Date(), handedOverBy: actor } });
  const cash = rows.filter((r) => r.collectedVia !== "UPI").reduce((s, r) => s + r.collectedPaise, 0);
  const upi = rows.filter((r) => r.collectedVia === "UPI").reduce((s, r) => s + r.collectedPaise, 0);
  return { cash, upi, count: rows.length };
}
