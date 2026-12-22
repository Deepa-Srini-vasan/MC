"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff, ROLE_ACCESS } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { limitKey } from "@/lib/core/rateLimit";
import { DEFAULT_SETTINGS } from "@/lib/core/settings";
import {
  assignRider, deliverWithCode, deliverWithPhoto, LocalDeliveryError, markCashHandedOver, markFailedAttempt, rescheduleLocal, resendDeliveryCode,
  riders, sendOutForDelivery, SlotError,
} from "@/lib/shipping/localDelivery";
import { FAIL_REASONS, FAIL_REASON_LABEL, isYmd, parseClock, timeRange, type FailReason } from "@/lib/shipping/localSlots";
import { rupees } from "@/lib/core/money";
import { balanceRiders } from "@/lib/shipping/riderBalance";
import type { FormResult } from "./orderActions";

/**
 * Local delivery (own riders). Settings-area actions: delivery area, slots, holidays, fee.
 * Dispatch actions (orders + delivery areas): assign rider, out for delivery, reschedule, cash hand-over.
 * Rider actions (delivery area): deliver with code or photo, failed attempt — riders only on orders
 * assigned to them. Every change is written to the Activity log; delivery codes never are.
 */

async function guard(area: string) {
  const u = await requireStaff(area);
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}
const canDispatch = (role: string) => (ROLE_ACCESS[role] ?? []).includes("orders");
async function dispatcher() {
  const u = await guard("delivery");
  if (!canDispatch(u.role)) throw new Error("Only office staff can do this");
  return u;
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const fail = (e: unknown): FormResult => {
  if (e instanceof LocalDeliveryError) return { error: e.message };
  if (e instanceof SlotError) return { error: SLOT_ERROR[e.problem] ?? "That slot can't be booked" };
  throw e;
};
const SLOT_ERROR: Record<string, string> = {
  FULL: "That slot is full. Pick another one or raise its capacity.",
  HOLIDAY: "That date is a delivery holiday.",
  DAY: "That slot doesn't run on that day of the week.",
  RANGE: "Pick a date from today up to 14 days ahead.",
  CUTOFF: "That slot has closed.",
  INACTIVE: "That slot is switched off.",
  UNKNOWN: "That slot no longer exists.",
  DATE: "Pick a valid date.",
};
const refreshAll = (orderId?: string) => {
  revalidatePath("/admin/local-deliveries", "layout");
  if (orderId) revalidatePath(`/admin/orders/${orderId}`);
};

/* ---------- Settings: switch, fee, days, attempts ---------- */

export async function saveLocalSettings(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const fee = Math.round(Number(str(fd, "fee").replace(/[^\d.]/g, "") || "0") * 100);
  const days = Math.round(Number(str(fd, "days")));
  const attempts = Math.round(Number(str(fd, "attempts")));
  if (!Number.isFinite(fee) || fee < 0 || fee > 100000) return { error: "Delivery fee must be between ₹0 and ₹1,000" };
  if (!(days >= 1 && days <= 14)) return { error: "Show slots for 1 to 14 days" };
  if (!(attempts >= 1 && attempts <= 5)) return { error: "Failed attempts must be 1 to 5" };
  const values: Record<string, string> = {
    localDeliveryOn: fd.get("on") === "1" ? "1" : "0",
    localDeliveryFeePaise: String(fee),
    localSlotDays: String(days),
    localMaxAttempts: String(attempts),
  };
  const changed: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    const old = await db.setting.findUnique({ where: { key } });
    if ((old?.value ?? String(DEFAULT_SETTINGS[key as keyof typeof DEFAULT_SETTINGS])) !== value) changed.push(`${key}=${value}`);
    await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  }
  if (changed.length) await logActivity(u.phone, "settings", "changed local delivery settings", { detail: changed.join(", ") });
  revalidatePath("/admin/local-delivery");
  return { ok: changed.length ? "Saved" : "Nothing changed" };
}

/* ---------- Settings: delivery area ---------- */

export async function addLocalPincodes(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const pins = [...new Set(str(fd, "pincodes").split(/[\s,;]+/).filter(Boolean))];
  const area = str(fd, "area").slice(0, 60) || null;
  if (!pins.length) return { error: "Type one or more 6-digit pincodes" };
  const bad = pins.filter((p) => !/^[1-9]\d{5}$/.test(p));
  if (bad.length) return { error: `Not valid pincodes: ${bad.slice(0, 5).join(", ")}` };
  if (pins.length > 200) return { error: "Add at most 200 pincodes at a time" };
  for (const pincode of pins) {
    await db.localPincode.upsert({ where: { pincode }, update: { active: true, ...(area ? { area } : {}) }, create: { pincode, area, active: true } });
  }
  await logActivity(u.phone, "settings", "added local delivery pincodes", { detail: `${pins.join(", ")}${area ? ` (${area})` : ""}` });
  revalidatePath("/admin/local-delivery");
  return { ok: `Added ${pins.length} pincode${pins.length === 1 ? "" : "s"}` };
}

export async function changeLocalPincode(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const pincode = str(fd, "pincode");
  const op = str(fd, "op");
  const row = await db.localPincode.findUnique({ where: { pincode } });
  if (!row) return { error: "Pincode not found" };
  if (op === "remove") await db.localPincode.delete({ where: { pincode } });
  else await db.localPincode.update({ where: { pincode }, data: { active: !row.active } });
  const what = op === "remove" ? "removed local delivery pincode" : row.active ? "paused local delivery pincode" : "resumed local delivery pincode";
  await logActivity(u.phone, "settings", what, { target: pincode });
  revalidatePath("/admin/local-delivery");
  return { ok: "Saved" };
}

/* ---------- Settings: slots ---------- */

export async function saveSlot(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const id = str(fd, "id");
  const startMin = parseClock(str(fd, "start"));
  const endMin = parseClock(str(fd, "end"));
  const days = fd.getAll("days").map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  const capacity = Math.round(Number(str(fd, "capacity")));
  const leadMinutes = Math.round(Number(str(fd, "lead")));
  if (startMin == null || endMin == null) return { error: "Enter start and end times" };
  if (endMin <= startMin) return { error: "The slot must end after it starts" };
  if (!days.length) return { error: "Tick at least one day" };
  if (!(capacity >= 1 && capacity <= 500)) return { error: "Capacity must be 1 to 500 orders" };
  if (!(leadMinutes >= 0 && leadMinutes <= 24 * 60)) return { error: "Booking closes 0 to 1,440 minutes before the slot" };
  const data = { startMin, endMin, days: [...new Set(days)].sort().join(","), capacity, leadMinutes, active: fd.get("active") === "1" };
  const label = timeRange(startMin, endMin);
  if (id) {
    const old = await db.deliverySlot.findUnique({ where: { id } });
    if (!old) return { error: "Slot not found" };
    await db.deliverySlot.update({ where: { id }, data });
    await logActivity(u.phone, "settings", "changed delivery slot", { target: label, targetId: id, detail: `days ${data.days} · ${capacity} orders · closes ${leadMinutes} min before${data.active ? "" : " · off"}` });
  } else {
    const s = await db.deliverySlot.create({ data });
    await logActivity(u.phone, "settings", "added delivery slot", { target: label, targetId: s.id, detail: `days ${data.days} · ${capacity} orders · closes ${leadMinutes} min before` });
  }
  revalidatePath("/admin/local-delivery");
  return { ok: "Slot saved" };
}

export async function deleteSlot(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const id = str(fd, "id");
  const s = await db.deliverySlot.findUnique({ where: { id } });
  if (!s) return { error: "Slot not found" };
  const upcoming = await db.order.count({ where: { slotId: id, status: { in: ["PENDING_PAYMENT", "COD_CONFIRM", "CONFIRMED", "PACKED", "SHIPPED"] } } });
  if (upcoming) return { error: `${upcoming} open order${upcoming === 1 ? " is" : "s are"} booked into this slot. Switch it off instead (untick “Taking orders”).` };
  await db.deliverySlot.delete({ where: { id } });
  await logActivity(u.phone, "settings", "deleted delivery slot", { target: timeRange(s.startMin, s.endMin), targetId: id });
  revalidatePath("/admin/local-delivery");
  return { ok: "Slot deleted" };
}

export async function changeHoliday(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const date = str(fd, "date");
  if (!isYmd(date)) return { error: "Pick a date" };
  if (str(fd, "op") === "remove") {
    await db.deliveryHoliday.deleteMany({ where: { date } });
    await logActivity(u.phone, "settings", "removed delivery holiday", { target: date });
  } else {
    const note = str(fd, "note").slice(0, 80) || null;
    await db.deliveryHoliday.upsert({ where: { date }, update: { note }, create: { date, note } });
    const booked = await db.order.count({ where: { deliveryMode: "LOCAL", slotDate: date, status: { notIn: ["CANCELLED", "REFUNDED", "DELIVERED"] } } });
    await logActivity(u.phone, "settings", "added delivery holiday", { target: date, detail: note ?? undefined });
    revalidatePath("/admin/local-delivery");
    return { ok: booked ? `Holiday added. ${booked} order${booked === 1 ? " is" : "s are"} already booked that day: reschedule ${booked === 1 ? "it" : "them"} from Local deliveries.` : "Holiday added" };
  }
  revalidatePath("/admin/local-delivery");
  return { ok: "Saved" };
}

/* ---------- Dispatch ---------- */

export async function assignRiderAction(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await dispatcher();
  const orderId = str(fd, "orderId");
  try {
    const { order, rider } = await assignRider(orderId, str(fd, "riderId") || null, u.phone);
    await logActivity(u.phone, "orders", rider ? "assigned local delivery rider" : "unassigned local delivery rider", { target: order.number, targetId: orderId, detail: rider ? rider.name ?? rider.phone : undefined });
  } catch (e) { return fail(e); }
  refreshAll(orderId);
  return { ok: "Saved" };
}

/** Shares a day's unassigned confirmed/packed local deliveries across active riders (same pincode → same rider). */
export async function shareOutRidersAction(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await dispatcher();
  const date = str(fd, "date");
  if (!isYmd(date)) return { error: "Pick a valid date." };
  const team = await riders();
  if (!team.length) return { error: "No active delivery riders. Add one on Staff & roles." };
  const day = await db.order.findMany({
    where: { deliveryMode: "LOCAL", slotDate: date, status: { in: ["CONFIRMED", "PACKED", "SHIPPED"] } },
    select: { id: true, number: true, status: true, riderId: true, shipPincode: true },
  });
  const loads = new Map<string, number>();
  for (const o of day) if (o.riderId) loads.set(o.riderId, (loads.get(o.riderId) ?? 0) + 1);
  const todo = day.filter((o) => !o.riderId && o.status !== "SHIPPED");
  if (!todo.length) return { ok: "Every delivery for this day already has a rider." };
  const plan = balanceRiders(todo.map((o) => ({ id: o.id, pincode: o.shipPincode })), team, loads);
  const name = new Map(team.map((r) => [r.id, r.name || r.phone]));
  const per = new Map<string, number>();
  let done = 0;
  const problems: string[] = [];
  for (const o of todo) {
    const riderId = plan.get(o.id);
    if (!riderId) continue;
    try {
      await assignRider(o.id, riderId, u.phone);
      per.set(riderId, (per.get(riderId) ?? 0) + 1);
      done++;
    } catch (e) {
      if (e instanceof LocalDeliveryError) problems.push(`${o.number}: ${e.message}`);
      else throw e;
    }
  }
  const summary = [...per.entries()].map(([r, n]) => `${name.get(r)} ${n}`).join(", ");
  await logActivity(u.phone, "orders", "shared out local deliveries", { target: date, detail: `${done} order(s): ${summary || "none"}` });
  refreshAll();
  return problems.length
    ? { error: `Assigned ${done}; couldn't assign ${problems.length}: ${problems.slice(0, 3).join("; ")}` }
    : { ok: `Assigned ${done} deliver${done === 1 ? "y" : "ies"}: ${summary}.` };
}

export async function outForDeliveryAction(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await dispatcher();
  const orderId = str(fd, "orderId");
  try {
    const o = await sendOutForDelivery(orderId, u.phone);
    await logActivity(u.phone, "orders", "sent order out for local delivery", { target: o.number, targetId: orderId });
  } catch (e) { return fail(e); }
  refreshAll(orderId);
  return { ok: "Out for delivery · code sent to the customer" };
}

export async function rescheduleAction(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await dispatcher();
  const orderId = str(fd, "orderId");
  const [date, slotId] = str(fd, "slot").split("|");
  if (!date || !slotId || !isYmd(date)) return { error: "Pick a new slot" };
  try {
    const r = await rescheduleLocal(orderId, { date, slotId }, u.phone);
    await logActivity(u.phone, "orders", "rescheduled local delivery", { target: r.order.number, targetId: orderId, detail: r.label });
    refreshAll(orderId);
    return { ok: `Moved to ${r.label} · customer told on WhatsApp` };
  } catch (e) { return fail(e); }
}

export async function resendCodeAction(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await dispatcher();
  const orderId = str(fd, "orderId");
  try {
    const o = await resendDeliveryCode(orderId);
    await db.order.update({ where: { id: orderId }, data: { deliveryOtpTries: 0 } });
    await logActivity(u.phone, "orders", "resent delivery code to customer", { target: o.number, targetId: orderId });
  } catch (e) { return fail(e); }
  refreshAll(orderId);
  return { ok: "Code sent again (wrong-code count reset)" };
}

export async function cashHandoverAction(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await dispatcher();
  const riderId = str(fd, "riderId");
  const day = str(fd, "day");
  if (!isYmd(day)) return { error: "Pick a day" };
  try {
    const r = await markCashHandedOver(riderId, day, u.phone);
    const rider = await db.user.findUnique({ where: { id: riderId }, select: { name: true, phone: true } });
    await logActivity(u.phone, "orders", "marked rider cash handed over", { target: rider?.name ?? rider?.phone ?? riderId, targetId: riderId, detail: `${day} · cash ${rupees(r.cash, { decimals: true })} · UPI ${rupees(r.upi, { decimals: true })} · ${r.count} orders` });
    revalidatePath("/admin/local-deliveries/cash");
    return { ok: `Handed over: cash ${rupees(r.cash, { decimals: true })}, UPI ${rupees(r.upi, { decimals: true })}` };
  } catch (e) { return fail(e); }
}

/* ---------- Rider ---------- */

const collection = (fd: FormData) => {
  const v = str(fd, "collected");
  return { via: v === "CASH" || v === "UPI" ? v : null } as const;
};

export async function deliverWithCodeAction(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("delivery");
  const wait = limitKey("deliveryOtp", u.id);
  if (wait) return { error: `Too many codes tried. Wait ${Math.ceil(wait / 60)} minute${wait > 60 ? "s" : ""}, or use photo proof.` };
  const orderId = str(fd, "orderId");
  const code = str(fd, "code").replace(/\D/g, "");
  if (code.length !== 4) return { error: "Enter the 4-digit code from the customer" };
  try {
    const a = await deliverWithCode(orderId, u, canDispatch(u.role), code, collection(fd));
    const o = await db.order.findUnique({ where: { id: orderId }, select: { number: true } });
    await logActivity(u.phone, "delivery", "delivered local order (customer code)", { target: o?.number, targetId: orderId, detail: a.collectedPaise ? `${rupees(a.collectedPaise, { decimals: true })} by ${a.collectedVia}` : undefined });
  } catch (e) { return fail(e); }
  refreshAll(orderId);
  return { ok: "Delivered" };
}

export async function deliverWithPhotoAction(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("delivery");
  const orderId = str(fd, "orderId");
  const photo = fd.get("photo");
  if (!(photo instanceof File) || photo.size === 0) return { error: "Take a photo of the parcel at the door" };
  try {
    const a = await deliverWithPhoto(orderId, u, canDispatch(u.role), photo, str(fd, "reason"), collection(fd));
    const o = await db.order.findUnique({ where: { id: orderId }, select: { number: true } });
    await logActivity(u.phone, "delivery", "delivered local order (photo proof)", { target: o?.number, targetId: orderId, detail: `${a.reason ?? ""}${a.collectedPaise ? ` · ${rupees(a.collectedPaise, { decimals: true })} by ${a.collectedVia}` : ""}` });
  } catch (e) { return fail(e); }
  refreshAll(orderId);
  return { ok: "Delivered with photo proof" };
}

export async function failedAttemptAction(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("delivery");
  const orderId = str(fd, "orderId");
  const reason = str(fd, "reason");
  if (!(FAIL_REASONS as readonly string[]).includes(reason)) return { error: "Pick what happened" };
  try {
    const o = await markFailedAttempt(orderId, u, canDispatch(u.role), reason as FailReason, str(fd, "note") || null);
    await logActivity(u.phone, "delivery", "recorded failed local delivery", { target: o.number, targetId: orderId, detail: `${FAIL_REASON_LABEL[reason]} · attempt ${o.deliveryAttempts}` });
  } catch (e) { return fail(e); }
  refreshAll(orderId);
  return { ok: "Recorded. The office will arrange a new time with the customer." };
}
