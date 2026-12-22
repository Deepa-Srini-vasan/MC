"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff, normalisePhone } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { shipOrder, cancelOrderShipment, requestReattempt, requestReturnToOrigin, markReturnedToStock } from "@/lib/shipping/courier/ship";
import { syncTracking } from "@/lib/shipping/courier/sync";
import { courierErrorMessage } from "@/lib/shipping/courier/types";
import { courierOptionsForOrder } from "@/lib/shipping/courier";
import { BLOCKED_COURIERS_KEY } from "@/lib/shipping/courierStats";
import { parseBlocked } from "@/lib/shipping/courierChoice";
import { rupees } from "@/lib/core/money";
import type { FormResult } from "./orderActions";

async function guard() {
  const u = await requireStaff("orders");
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

function refresh(orderId?: string) {
  revalidatePath("/admin/shipments");
  revalidatePath("/admin/orders");
  if (orderId) revalidatePath(`/admin/orders/${orderId}`);
}

const orderNumber = async (id: string) => (await db.order.findUnique({ where: { id }, select: { number: true } }))?.number ?? id;

/** Back to the shipments page with a message, keeping the chosen tab and period. */
function back(fd: FormData, notice: string): never {
  const q = new URLSearchParams();
  const tab = String(fd.get("tab") ?? "");
  const days = String(fd.get("days") ?? "");
  if (/^[a-z]+$/.test(tab)) q.set("tab", tab);
  if (/^\d+$/.test(days)) q.set("days", days);
  q.set("notice", notice.slice(0, 600));
  redirect(`/admin/shipments?${q.toString()}`);
}

const idsFrom = (fd: FormData) => [...new Set(fd.getAll("ids").map(String).filter(Boolean))].slice(0, 100);

/* ---------- Booking ---------- */

export async function bookCourier(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  try {
    const b = await shipOrder(id, u.phone);
    await logActivity(u.phone, "orders", "booked courier", { target: await orderNumber(id), targetId: id, detail: `${b.courier} · AWB ${b.awb}` });
    refresh(id);
    return { ok: `Booked with ${b.courier} · AWB ${b.awb}` };
  } catch (e) {
    return { error: courierErrorMessage(e) };
  }
}

/** Books with the courier staff picked on Compare couriers (the price is checked again with the provider). */
export async function bookChosenCourier(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  const courierId = String(fd.get("courierId") ?? "");
  if (!courierId) return { error: "Choose a courier first." };
  try {
    const options = await courierOptionsForOrder(id);
    const o = options.find((x) => x.id === courierId);
    if (!o) return { error: "That courier no longer serves this order. Reload the page to see the current list." };
    const b = await shipOrder(id, u.phone, { courierId, courierReason: `picked by staff: ${rupees(o.ratePaise)}${o.etaDays !== null ? `, ~${o.etaDays} days` : ""}` });
    await logActivity(u.phone, "orders", "booked courier", { target: await orderNumber(id), targetId: id, detail: `${b.courier} (picked by staff) · AWB ${b.awb}` });
    refresh(id);
    return { ok: `Booked with ${b.courier} · AWB ${b.awb}` };
  } catch (e) {
    return { error: courierErrorMessage(e) };
  }
}

/** Courier names never to use (Shipments → Courier choice). Changing store-wide rules needs Settings access. */
export async function saveBlockedCouriers(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await requireStaff("settings");
  if (!u || u.mustChangePassword) return { error: "Only staff with Settings access can change courier choice." };
  const list = parseBlocked(String(fd.get("blocked") ?? "").slice(0, 2000));
  const value = list.join("\n");
  const before = (await db.setting.findUnique({ where: { key: BLOCKED_COURIERS_KEY } }))?.value ?? "";
  if (before === value) return { ok: "Nothing changed." };
  await db.setting.upsert({ where: { key: BLOCKED_COURIERS_KEY }, create: { key: BLOCKED_COURIERS_KEY, value }, update: { value } });
  await logActivity(u.phone, "settings", "changed blocked couriers", { detail: list.length ? list.join(", ") : "none" });
  revalidatePath("/admin/shipments");
  return { ok: list.length ? `Saved. ${list.length} courier name${list.length === 1 ? "" : "s"} blocked.` : "Saved. No couriers are blocked." };
}

export async function bulkBookCourier(fd: FormData) {
  const u = await guard();
  const ids = idsFrom(fd);
  if (!ids.length) back(fd, "Tick at least one order first.");
  const booked: string[] = [];
  const failed: string[] = [];
  for (const id of ids) {
    const number = await orderNumber(id);
    try {
      const b = await shipOrder(id, u.phone, { note: "Bulk booking from Shipments" });
      booked.push(`${number} (${b.awb})`);
    } catch (e) {
      failed.push(`${number}: ${courierErrorMessage(e)}`);
    }
  }
  if (booked.length) await logActivity(u.phone, "orders", "bulk booked courier", { target: `${booked.length} orders`, detail: booked.join(", ") });
  refresh();
  back(fd, `${booked.length ? `Booked ${booked.length} order${booked.length === 1 ? "" : "s"}.` : "No orders were booked."}${failed.length ? ` Not booked: ${failed.slice(0, 5).join("; ")}${failed.length > 5 ? "…" : ""}` : ""}`);
}

/* ---------- Tracking ---------- */

export async function refreshTracking(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  const r = await syncTracking(id);
  if (r.error) return { error: r.error };
  await logActivity(u.phone, "orders", "refreshed tracking", { target: r.number, targetId: id, detail: `${r.added} new scan(s)` });
  refresh(id);
  return { ok: r.added ? `${r.added} new update${r.added === 1 ? "" : "s"} from the courier` : "No new updates from the courier" };
}

export async function bulkRefreshTracking(fd: FormData) {
  const u = await guard();
  const ids = idsFrom(fd);
  const all = fd.get("all") === "1";
  if (!all && !ids.length) back(fd, "Tick at least one shipment first, or use Refresh all.");
  const targets = !all
    ? ids
    : (await db.order.findMany({ where: { status: { in: ["SHIPPED", "RTO"] }, awb: { not: null }, shipProvider: { not: null } }, select: { id: true }, take: 100 })).map((o) => o.id);
  let updated = 0;
  const failed: string[] = [];
  for (const id of targets) {
    const r = await syncTracking(id);
    if (r.error) failed.push(`${r.number}: ${r.error}`);
    else if (r.added) updated++;
  }
  await logActivity(u.phone, "orders", "refreshed tracking (bulk)", { target: `${targets.length} orders`, detail: `${updated} with new scans${failed.length ? `, ${failed.length} failed` : ""}` });
  refresh();
  back(fd, `Checked ${targets.length} shipment${targets.length === 1 ? "" : "s"}, ${updated} had new updates.${failed.length ? ` Couldn't check: ${failed.slice(0, 5).join("; ")}${failed.length > 5 ? "…" : ""}` : ""}`);
}

export async function cancelShipment(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  if (fd.get("confirm") !== "on") return { error: "Tick the box to confirm cancelling the shipment" };
  try {
    const o = await cancelOrderShipment(id, u.phone);
    await logActivity(u.phone, "orders", "cancelled shipment", { target: o.number, targetId: id, detail: `${o.courier} · AWB ${o.awb}` });
    refresh(id);
    return { ok: "Shipment cancelled. The order is back to Packed and can be booked again." };
  } catch (e) {
    return { error: courierErrorMessage(e) };
  }
}

/* ---------- Failed delivery (NDR) ---------- */

export async function ndrReattempt(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  const dateRaw = String(fd.get("date") ?? "").trim();
  let date: Date | null = null;
  if (dateRaw) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) return { error: "Choose a valid date" };
    date = new Date(`${dateRaw}T00:00:00+05:30`);
    const today = new Date(new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10) + "T00:00:00+05:30");
    if (+date < +today) return { error: "The re-attempt date can't be in the past" };
    if (+date - +today > 7 * 86400_000) return { error: "Couriers only hold parcels for a few days: choose a date within the next 7 days" };
  }
  const phoneRaw = String(fd.get("phone") ?? "").trim();
  const phone = phoneRaw ? normalisePhone(phoneRaw) : null;
  if (phoneRaw && !phone) return { error: "Enter a valid 10-digit Indian mobile number, or leave it blank" };
  const address = String(fd.get("address") ?? "").trim().slice(0, 200) || null;
  const note = String(fd.get("note") ?? "").trim().slice(0, 200) || null;
  try {
    const { order, detail } = await requestReattempt(id, u.phone, { date, phone, address, note });
    await logActivity(u.phone, "orders", "requested delivery re-attempt", { target: order.number, targetId: id, detail });
    refresh(id);
    return { ok: "Re-attempt requested. The customer has been told on WhatsApp." };
  } catch (e) {
    return { error: courierErrorMessage(e) };
  }
}

export async function ndrReturn(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  const reason = String(fd.get("reason") ?? "").trim().slice(0, 200);
  try {
    const { order, rtoReason } = await requestReturnToOrigin(id, u.phone, reason);
    await logActivity(u.phone, "orders", "requested return to origin", { target: order.number, targetId: id, detail: rtoReason });
    refresh(id);
    return { ok: "Return to origin requested. The order moves to RTO when the courier confirms." };
  } catch (e) {
    return { error: courierErrorMessage(e) };
  }
}

/* ---------- Returns (RTO) ---------- */

export async function markRtoReceived(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  const note = String(fd.get("note") ?? "").trim().slice(0, 200) || undefined;
  try {
    const o = await markReturnedToStock(id, u.phone, note);
    void import("@/lib/catalog/backInStock").then((m) => m.kickBackInStock()); // released units may be back on sale
    await logActivity(u.phone, "orders", "received RTO parcel back", { target: o.number, targetId: id, detail: note });
    refresh(id);
    return {
      ok: o.paymentStatus === "REFUND_PENDING"
        ? "Received back and stock released. This order was prepaid: record the refund on the order page."
        : "Received back and stock released. Order cancelled.",
    };
  } catch (e) {
    return { error: courierErrorMessage(e) };
  }
}
