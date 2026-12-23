import type { Prisma, Order } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getSettings, type StoreSettings } from "@/lib/core/settings";
import { addDays, anyOpenSlot, bookingKey, istParts, listSlotDays, slotLabel, slotProblem, type SlotDay, type SlotProblem } from "@/lib/shipping/localSlots";

/**
 * Local delivery area and slot booking (database side). Kept apart from ./localDelivery.ts so
 * ./orders.ts can book a slot inside createOrder's transaction without an import cycle.
 */

type Tx = Prisma.TransactionClient;
type Client = Tx | typeof db;

/** Order statuses that hold a place in a slot (everything except cancelled / refunded). */
const NOT_BOOKED = ["CANCELLED", "REFUNDED"];
export const OWN_DELIVERY = "Own delivery";

export const localOn = (s: StoreSettings) => s.localDeliveryOn === 1;

/** Our own riders deliver to this pincode (local delivery on and the pincode active). */
export async function isLocalPincode(pincode: string, settings?: StoreSettings) {
  const s = settings ?? (await getSettings());
  if (!localOn(s) || !/^[1-9]\d{5}$/.test(pincode)) return false;
  return !!(await db.localPincode.findFirst({ where: { pincode, active: true }, select: { pincode: true } }));
}

async function holidaySet(client: Client, from: string, to: string) {
  const rows = await client.deliveryHoliday.findMany({ where: { date: { gte: from, lte: to } }, select: { date: true } });
  return new Set(rows.map((r) => r.date));
}

/** Non-cancelled orders booked per (date, slot) for these dates. */
async function bookedCounts(client: Client, dates: string[], excludeOrderId?: string) {
  const rows = await client.order.groupBy({
    by: ["slotDate", "slotId"],
    where: { deliveryMode: "LOCAL", slotDate: { in: dates }, status: { notIn: NOT_BOOKED }, ...(excludeOrderId ? { id: { not: excludeOrderId } } : {}) },
    _count: { _all: true },
  });
  const m = new Map<string, number>();
  for (const r of rows) if (r.slotDate && r.slotId) m.set(bookingKey(r.slotDate, r.slotId), r._count._all);
  return m;
}

/**
 * Slots for checkout. `local` is true only when the pincode is in the local area AND at least one
 * slot can still be booked; otherwise the order goes by courier as before.
 */
export async function slotDaysFor(pincode: string, now = new Date()): Promise<{ local: boolean; feePaise: number; days: SlotDay[] }> {
  const s = await getSettings();
  if (!(await isLocalPincode(pincode, s))) return { local: false, feePaise: 0, days: [] };
  const days = await allSlotDays(now, s);
  return { local: anyOpenSlot(days), feePaise: Math.max(0, s.localDeliveryFeePaise), days };
}

/** Slot listing for the next N days (Settings localSlotDays), regardless of pincode. */
export async function allSlotDays(now = new Date(), settings?: StoreSettings, extraDays = 0) {
  const s = settings ?? (await getSettings());
  const n = Math.min(14, Math.max(1, s.localSlotDays)) + extraDays;
  const today = istParts(now).ymd;
  const dates = Array.from({ length: n }, (_, i) => addDays(today, i));
  const [templates, holidays, booked] = await Promise.all([
    db.deliverySlot.findMany({ where: { active: true } }),
    holidaySet(db, dates[0], dates[dates.length - 1]),
    bookedCounts(db, dates),
  ]);
  return listSlotDays(templates, { now, days: n, holidays, booked });
}

/** Is this order priced and delivered locally? (pincode local + a slot open). */
export async function localModeFor(pincode: string | null | undefined) {
  if (!pincode) return false;
  return (await slotDaysFor(pincode)).local;
}

export class SlotError extends Error {
  constructor(public problem: SlotProblem) { super(`SLOT_${problem}`); }
}

/**
 * Checks and books a slot inside an order transaction. The slot row is written first (bookSeq + 1),
 * which locks it until the transaction ends, so two orders can't both take the last place: the
 * second waits, then counts again and sees the first one (PostgreSQL READ COMMITTED; SQLite runs
 * one writer at a time anyway). Throws SlotError. Staff (reschedule) may skip the cut-off and book
 * up to 14 days ahead; capacity always applies.
 */
export async function bookSlotTx(tx: Tx, sel: { date: string; slotId: string }, opts: { now?: Date; excludeOrderId?: string; staff?: boolean } = {}) {
  const now = opts.now ?? new Date();
  const s = await getSettings(tx);
  const locked = await tx.deliverySlot.updateMany({ where: { id: sel.slotId }, data: { bookSeq: { increment: 1 } } });
  if (locked.count !== 1) throw new SlotError("UNKNOWN");
  const t = await tx.deliverySlot.findUnique({ where: { id: sel.slotId } });
  const holidays = await holidaySet(tx, sel.date, sel.date);
  const booked = (await bookedCounts(tx, [sel.date], opts.excludeOrderId)).get(bookingKey(sel.date, sel.slotId)) ?? 0;
  const days = opts.staff ? 14 : Math.min(14, Math.max(1, s.localSlotDays));
  let p = slotProblem(t, sel.date, { now, days, holidays, booked });
  if (opts.staff && p === "CUTOFF") p = booked >= t!.capacity ? "FULL" : null;
  if (p) throw new SlotError(p);
  return { slotDate: sel.date, slotId: t!.id, slotStartMin: t!.startMin, slotEndMin: t!.endMin };
}

/** "Thu 5 Dec, 4–7 pm" for a LOCAL order with a slot, else null. */
export function orderSlotLabel(o: Pick<Order, "deliveryMode" | "slotDate" | "slotStartMin" | "slotEndMin">, locale = "en-IN") {
  if (o.deliveryMode !== "LOCAL" || !o.slotDate || o.slotStartMin == null || o.slotEndMin == null) return null;
  return slotLabel(o.slotDate, o.slotStartMin, o.slotEndMin, locale);
}

