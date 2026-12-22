"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { canRefund, refundLimitFor, refundLimitMessage } from "@/lib/orders/refundLimits";
import { getSettings } from "@/lib/core/settings";
import { logActivity } from "@/lib/core/audit";
import { rupees } from "@/lib/core/money";
import { awardPoints, reversePointsForReturn } from "@/lib/marketing/loyalty";
import { bookReturnPickup, courierErrorMessage } from "@/lib/shipping/courier";
import {
  ReturnError, RETURN_STATUS_LABEL, createReplacementOrder, notifyReturn, pointsFor, refundLimit, restockReturn, syncOrderStatus,
} from "@/lib/orders/returns";
import { recordOrderRefund, type FormResult } from "./orderActions";
import { refundable } from "./(panel)/orders/helpers";
import { CreditNoteError, issueRefundCreditNote } from "@/lib/finance/creditNotes";

async function guard() {
  const u = await requireStaff("orders");
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

const paise = (v: FormDataEntryValue | null) => Math.round(Number(String(v ?? "0").replace(/[^\d.]/g, "")) * 100);
const text = (v: FormDataEntryValue | null, max = 300) => String(v ?? "").trim().slice(0, max);

async function load(id: string) {
  return db.returnRequest.findUnique({
    where: { id },
    include: { items: true, order: { include: { items: true, user: { select: { email: true, phone: true } } } } },
  });
}
type Loaded = NonNullable<Awaited<ReturnType<typeof load>>>;

/** Order history note, activity log, customer message and page refresh after any change. */
async function after(r: Loaded, actor: string, action: string, note: string, notifyStatus?: string, notifyExtra?: string) {
  await db.orderEvent.create({ data: { orderId: r.orderId, status: (await db.order.findUnique({ where: { id: r.orderId }, select: { status: true } }))?.status ?? r.order.status, actor, note: `${r.number}: ${note}` } });
  await logActivity(actor, "orders", action, { target: r.number, targetId: r.id, detail: `${r.order.number} · ${note}` });
  if (notifyStatus) await notifyReturn({ number: r.number, orderNumber: r.order.number, phone: r.order.shipPhone }, notifyStatus, notifyExtra);
  revalidatePath("/admin/returns");
  revalidatePath(`/admin/returns/${r.id}`);
  revalidatePath(`/admin/orders/${r.orderId}`);
  revalidatePath(`/order/${r.order.number}`);
}

/** Moves the request only if it is still in one of `from` (guards against double clicks and two staff at once). */
async function move(id: string, from: string[], data: Parameters<typeof db.returnRequest.updateMany>[0]["data"]) {
  const res = await db.returnRequest.updateMany({ where: { id, status: { in: from } }, data });
  return res.count === 1;
}

const stale = (r: Loaded): FormResult => ({ error: `This request is now "${RETURN_STATUS_LABEL[r.status] ?? r.status}". Reload the page to see the latest.` });

async function bookPickup(r: Loaded) {
  const variants = await db.variant.findMany({ where: { id: { in: r.order.items.map((i) => i.variantId) } }, select: { id: true, weightGrams: true } });
  const lines = r.items.map((it) => {
    const oi = r.order.items.find((i) => i.id === it.orderItemId)!;
    return { oi, qty: it.qty, grams: (variants.find((v) => v.id === oi.variantId)?.weightGrams ?? 300) * it.qty };
  });
  const o = r.order;
  return bookReturnPickup({
    returnNumber: r.number,
    orderNumber: o.number,
    createdAt: r.createdAt,
    totalPaise: lines.reduce((s, l) => s + l.oi.unitPaise * l.qty, 0),
    weightGrams: Math.max(100, lines.reduce((s, l) => s + l.grams, 0)),
    from: { name: o.shipName, phone: o.shipPhone, email: o.user.email, line1: o.shipLine1, line2: o.shipLine2, city: o.shipCity, state: o.shipState, pincode: o.shipPincode },
    items: lines.map((l) => ({ name: `${l.oi.productName} ${l.oi.variantLabel}`, sku: l.oi.sku, qty: l.qty, unitPaise: l.oi.unitPaise, hsn: l.oi.hsnCode })),
  });
}

const tomorrow = () => new Date(Date.now() + 86_400_000);

/* ---------- Approve / reject ---------- */

export async function approveReturn(_p: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const r = await load(text(fd.get("id")));
  if (!r) return { error: "Request not found" };
  if (r.status !== "REQUESTED") return stale(r);
  const pickup = text(fd.get("pickup")); // none | book | manual
  if (!["none", "book", "manual"].includes(pickup)) return { error: "Choose whether a pickup is needed" };
  const courier = text(fd.get("courier"), 60);
  const awb = text(fd.get("awb"), 60);
  if (pickup === "manual" && (!courier || !awb)) return { error: "Enter the courier name and the pickup AWB, or choose to book through the courier" };
  const note = text(fd.get("note"), 300) || null;

  const ok = await move(r.id, ["REQUESTED"], {
    status: pickup === "manual" ? "PICKUP_SCHEDULED" : "APPROVED",
    pickupNeeded: pickup !== "none",
    decidedBy: u.phone,
    decidedAt: new Date(),
    ...(note ? { staffNote: note } : {}),
    ...(pickup === "manual" ? { pickupCourier: courier, pickupAwb: awb, pickupDate: tomorrow() } : {}),
  });
  if (!ok) return stale((await load(r.id))!);
  await syncOrderStatus(r.orderId, u.phone, `Return ${r.number} approved`);
  const what = pickup === "none" ? "approved, no pickup needed" : pickup === "manual" ? `approved, pickup ${courier} ${awb}` : "approved, booking pickup";
  await after(r, u.phone, "approved return", what, "APPROVED", pickup === "none" ? "You don't need to send anything back." : "We'll arrange a pickup and send you the details.");
  if (pickup === "manual") await notifyReturn({ number: r.number, orderNumber: r.order.number, phone: r.order.shipPhone }, "PICKUP_SCHEDULED", `${courier}, AWB ${awb}`);

  if (pickup === "book") {
    const res = await schedulePickupNow(r.id, u.phone);
    if (res.error) return { error: `Approved, but the pickup couldn't be booked: ${res.error} Book it again or enter the AWB by hand below.` };
    return { ok: `Approved. ${res.ok}` };
  }
  return { ok: pickup === "none" ? "Approved. The customer keeps the item; you can refund or replace now." : "Approved and pickup details saved." };
}

async function schedulePickupNow(id: string, actor: string): Promise<FormResult> {
  const r = await load(id);
  if (!r) return { error: "Request not found" };
  if (r.status !== "APPROVED" || !r.pickupNeeded) return stale(r);
  let booked;
  try {
    booked = await bookPickup(r);
  } catch (e) {
    return { error: courierErrorMessage(e) };
  }
  const ok = await move(r.id, ["APPROVED"], { status: "PICKUP_SCHEDULED", pickupCourier: booked.courier, pickupAwb: booked.awb, pickupDate: tomorrow() });
  if (!ok) return stale((await load(r.id))!);
  await after(r, actor, "booked return pickup", `reverse pickup booked with ${booked.courier}, AWB ${booked.awb}`, "PICKUP_SCHEDULED", `${booked.courier}, AWB ${booked.awb}`);
  return { ok: `Pickup booked with ${booked.courier}, AWB ${booked.awb}.` };
}

export async function rejectReturn(_p: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const r = await load(text(fd.get("id")));
  if (!r) return { error: "Request not found" };
  const reason = text(fd.get("reason"), 300);
  if (reason.length < 5) return { error: "Write the reason for the customer (at least a few words)" };
  if (!(await move(r.id, ["REQUESTED"], { status: "REJECTED", staffNote: reason, decidedBy: u.phone, decidedAt: new Date() }))) return stale(r);
  await syncOrderStatus(r.orderId, u.phone);
  await after(r, u.phone, "rejected return", `rejected: ${reason}`, "REJECTED", reason);
  return { ok: "Rejected. The customer has been told why." };
}

/* ---------- Pickup and receiving ---------- */

export async function scheduleReturnPickup(_p: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const id = text(fd.get("id"));
  const r = await load(id);
  if (!r) return { error: "Request not found" };
  if (r.status !== "APPROVED" || !r.pickupNeeded) return stale(r);
  const courier = text(fd.get("courier"), 60);
  const awb = text(fd.get("awb"), 60);
  if (!courier && !awb) return schedulePickupNow(id, u.phone);
  if (!courier || !awb) return { error: "Enter both the courier name and the AWB, or leave both blank to book through the courier" };
  if (!(await move(id, ["APPROVED"], { status: "PICKUP_SCHEDULED", pickupCourier: courier, pickupAwb: awb, pickupDate: tomorrow() }))) return stale(r);
  await after(r, u.phone, "entered return pickup", `pickup ${courier} ${awb} entered by hand`, "PICKUP_SCHEDULED", `${courier}, AWB ${awb}`);
  return { ok: "Pickup details saved." };
}

export async function markReturnPickedUp(_p: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const r = await load(text(fd.get("id")));
  if (!r) return { error: "Request not found" };
  if (!(await move(r.id, ["PICKUP_SCHEDULED"], { status: "PICKED_UP" }))) return stale(r);
  await after(r, u.phone, "marked return picked up", "picked up from customer", "PICKED_UP");
  return { ok: "Marked as picked up." };
}

export async function receiveReturn(_p: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const r = await load(text(fd.get("id")));
  if (!r) return { error: "Request not found" };
  const qc = text(fd.get("qc"));
  if (qc !== "PASS" && qc !== "FAIL") return { error: "Choose whether the items passed the check" };
  const qcNote = text(fd.get("qcNote"), 300) || null;
  if (qc === "FAIL" && !qcNote) return { error: "Write what was wrong with the returned items" };
  const restock = qc === "PASS" && fd.get("restock") === "on";
  let summary = "";
  try {
    await db.$transaction(async (tx) => {
      const res = await tx.returnRequest.updateMany({
        where: { id: r.id, status: { in: ["PICKUP_SCHEDULED", "PICKED_UP", "APPROVED"] }, pickupNeeded: true },
        data: { status: "RECEIVED", qcResult: qc, qcNote, restocked: restock },
      });
      if (res.count !== 1) throw new ReturnError("stale");
      summary = await restockReturn(tx, r.id, u.phone, restock);
    });
  } catch (e) {
    if (e instanceof ReturnError) return stale(r);
    throw e;
  }
  if (restock) void import("@/lib/catalog/backInStock").then((m) => m.kickBackInStock()); // returned units may be back on sale
  await after(r, u.phone, "received return", `received, check ${qc === "PASS" ? "passed" : "failed"}${qcNote ? ` (${qcNote})` : ""}${summary ? `; stock: ${summary}` : ""}`, "RECEIVED");
  return { ok: `Received. ${restock ? "Good units are back in stock." : "Nothing was put back in stock."}` };
}

/* ---------- Refund ---------- */

/**
 * GST credit note for a return refunded outside the order's money refunds (Club points): the
 * returned items, up to the refund value. One per return request; never blocks the refund itself.
 */
async function issueReturnCreditNote(r: Loaded, amountPaise: number, includeShipping: boolean, actor: string, note: string) {
  if (await db.creditNote.findFirst({ where: { returnId: r.id }, select: { id: true } })) return null;
  try {
    const cn = await db.$transaction((tx) => issueRefundCreditNote(tx, r.order, {
      amountPaise, actor, note, reason: "RETURN", returnId: r.id, includeShipping,
      items: r.items.map((i) => ({ orderItemId: i.orderItemId, qty: i.qty })),
    }));
    if (cn) await logActivity(actor, "orders", "issued credit note", { target: cn.number, targetId: cn.id, detail: `${r.number} · order ${r.order.number} · ${rupees(cn.totalPaise, { decimals: true })}` });
    return cn;
  } catch (e) {
    if (e instanceof CreditNoteError) {
      await logActivity(actor, "orders", "credit note not issued", { target: r.number, targetId: r.id, detail: e.message });
      return null;
    }
    throw e;
  }
}

export async function refundReturn(_p: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const r = await load(text(fd.get("id")));
  if (!r) return { error: "Request not found" };
  const canRefundNow = (r.status === "APPROVED" && !r.pickupNeeded) || r.status === "RECEIVED" || (r.status === "REPLACED" && r.type === "EXCHANGE");
  if (!canRefundNow) return { error: r.pickupNeeded && ["APPROVED", "PICKUP_SCHEDULED", "PICKED_UP"].includes(r.status) ? "Refund once the items are received and checked" : stale(r).error };
  const method = text(fd.get("method")); // SOURCE | UPI | BANK | WALLET | POINTS
  const amount = paise(fd.get("amount"));
  const reference = text(fd.get("reference"), 80);
  const limit = await refundLimit(r);
  if (!canRefund(u.role)) return { error: "Your role can't record refunds. Ask a manager, accounts or support." };
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter the refund amount in rupees" };
  if (amount > limit.max) return { error: `The policy allows up to ${rupees(limit.max, { decimals: true })} for this request (${limit.why})` };
  const exchangeDiff = r.status === "REPLACED";

  if (method === "POINTS") {
    // Points refunds count toward the Support refund limit too.
    const cap = refundLimitFor(u.role, await getSettings());
    if (cap != null && amount > cap) return { error: refundLimitMessage(cap, 0) };
    const pts = pointsFor(amount);
    const claimed = exchangeDiff
      ? (await db.returnRequest.updateMany({ where: { id: r.id, status: "REPLACED", refundPaise: 0 }, data: { refundPaise: amount } })).count === 1
      : await move(r.id, [r.status], { status: "REFUNDED", resolution: "POINTS", refundPaise: amount });
    if (!claimed) return stale(r);
    await awardPoints(r.userId, pts, "ADJUST", `Refund for ${r.number} as Club points (incl. bonus)`, r.orderId);
    const cn = await issueReturnCreditNote(r, amount, !exchangeDiff && !!limit.shipping, u.phone, `${r.number}: refunded as ${pts} Club points`);
    if (!exchangeDiff && limit.pointsBack) await awardPoints(r.userId, limit.pointsBack, "ADJUST", `Points used on order ${r.order.number} returned (${r.number})`, r.orderId);
    if (!exchangeDiff) await takeBackEarnedPoints(r);
    await syncOrderStatus(r.orderId, u.phone);
    await after(r, u.phone, "refunded return as points", `${pts} Club points for ${rupees(amount, { decimals: true })}${limit.pointsBack && !exchangeDiff ? ` + ${limit.pointsBack} points used on the order returned` : ""}`, exchangeDiff ? undefined : "REFUNDED", `${pts} Club points added to your account`);
    if (exchangeDiff) await notifyReturn({ number: r.number, orderNumber: r.order.number, phone: r.order.shipPhone }, "REFUNDED", `${pts} Club points for the price difference`);
    return { ok: `${pts} Club points given to the customer.${cn ? ` Credit note ${cn.number} issued.` : ""}` };
  }

  const label = method === "SOURCE" ? "Payment gateway" : method === "UPI" ? "UPI" : method === "BANK" ? "Bank transfer" : method === "WALLET" ? "WALLET" : null;
  if (!label) return { error: "Choose how the refund is paid" };
  if (method === "SOURCE" && r.order.paymentMethod === "WALLET") return { error: "This order was paid from the store wallet: refund it to the wallet" };
  // Wallet-paid parts go back to the wallet without a reference; the order refund checks the rest.
  if (!reference && method !== "WALLET" && !(r.order.walletPaise > 0)) return { error: method === "SOURCE" ? "Enter the gateway refund id (e.g. rfnd_…)" : "Enter the UTR / transaction reference" };
  const max = refundable(r.order);
  if (amount > max) return { error: `Only ${rupees(max, { decimals: true })} of this order's payment is left to refund. Use Club points for the rest, or check the order's refunds.` };

  // Claim first so a second click can't pay twice; put it back if the payment record fails.
  const prev = { status: r.status, resolution: r.resolution, refundPaise: r.refundPaise };
  const claimed = exchangeDiff
    ? (await db.returnRequest.updateMany({ where: { id: r.id, status: "REPLACED", refundPaise: 0 }, data: { refundPaise: amount } })).count === 1
    : await move(r.id, [r.status], { status: "REFUNDED", resolution: method === "SOURCE" ? "REFUND_SOURCE" : method === "WALLET" ? "WALLET" : "REFUND_BANK", refundPaise: amount });
  if (!claimed) return stale(r);
  const res = await recordOrderRefund({
    orderId: r.orderId, amountPaise: amount, method: label, reference, moveStatus: true, context: `for return ${r.number}`,
    // Credit note for exactly the returned items (plus delivery when the policy refunds it).
    creditNote: { reason: "RETURN", returnId: r.id, items: r.items.map((i) => ({ orderItemId: i.orderItemId, qty: i.qty })), includeShipping: !exchangeDiff && !!limit.shipping },
  });
  if (res.error) {
    await db.returnRequest.update({ where: { id: r.id }, data: prev });
    return { error: res.error };
  }
  if (!exchangeDiff && limit.pointsBack) await awardPoints(r.userId, limit.pointsBack, "ADJUST", `Points used on order ${r.order.number} returned (${r.number})`, r.orderId);
  if (!exchangeDiff) await takeBackEarnedPoints(r);
  await syncOrderStatus(r.orderId, u.phone);
  const where = method === "SOURCE" ? "to the original payment" : method === "WALLET" ? "to the store wallet" : r.refundUpi && method === "UPI" ? `to ${r.refundUpi}` : `by ${label.toLowerCase()}`;
  await after(r, u.phone, "refunded return", `refund ${rupees(amount, { decimals: true })} ${where}${reference ? ` (ref ${reference})` : ""}${res.creditNote ? `, credit note ${res.creditNote}` : ""}`, "REFUNDED", `${rupees(amount, { decimals: true })} ${where}`);
  return { ok: `${res.ok} ${limit.pointsBack && !exchangeDiff ? `${limit.pointsBack} points used on the order were returned too.` : ""}`.trim() };
}

/** Points earned on the order for the returned items are taken back (value of those items, in proportion). */
async function takeBackEarnedPoints(r: Loaded) {
  const byId = new Map(r.order.items.map((i) => [i.id, i]));
  const goods = r.items.reduce((sum, ri) => {
    const oi = byId.get(ri.orderItemId);
    return oi && oi.qty > 0 ? sum + Math.round((oi.linePaise / oi.qty) * ri.qty) : sum;
  }, 0);
  await reversePointsForReturn(r.order, goods, r.number);
}

/* ---------- Replacement / exchange ---------- */

export async function createReturnReplacement(_p: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const r = await load(text(fd.get("id")));
  if (!r) return { error: "Request not found" };
  if (!((r.status === "APPROVED" && !r.pickupNeeded) || r.status === "RECEIVED")) {
    return { error: r.pickupNeeded && ["APPROVED", "PICKUP_SCHEDULED", "PICKED_UP"].includes(r.status) ? "Send the replacement once the items are received and checked" : stale(r).error };
  }
  let created;
  try {
    created = await createReplacementOrder(r.id, u.phone);
  } catch (e) {
    if (e instanceof ReturnError) return { error: e.message };
    throw e;
  }
  await syncOrderStatus(r.orderId, u.phone);
  await after(r, u.phone, "created replacement order", `${r.type === "EXCHANGE" ? "exchange" : "replacement"} order ${created.order.number} created`, "REPLACED", created.order.number);
  await logActivity(u.phone, "orders", "created replacement order", { target: created.order.number, targetId: created.order.id, detail: `For ${r.number} (order ${r.order.number})` });
  revalidatePath("/admin/orders");
  return { ok: `Replacement order ${created.order.number} created and confirmed. Pack and ship it like any other order.` };
}

/* ---------- Close ---------- */

export async function closeReturn(_p: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const r = await load(text(fd.get("id")));
  if (!r) return { error: "Request not found" };
  const note = text(fd.get("note"), 300);
  const finished = ["REFUNDED", "REPLACED"].includes(r.status);
  if (!finished && note.length < 5) return { error: "Closing without a refund or replacement: write why for the customer" };
  if (!(await move(r.id, ["APPROVED", "PICKUP_SCHEDULED", "PICKED_UP", "RECEIVED", "REFUNDED", "REPLACED"], { status: "CLOSED", ...(note ? { staffNote: note } : {}) }))) return stale(r);
  await syncOrderStatus(r.orderId, u.phone, finished ? undefined : `Return ${r.number} closed without refund`);
  await after(r, u.phone, "closed return", finished ? `closed${note ? `: ${note}` : ""}` : `closed without refund: ${note}`, finished ? undefined : "CLOSED", finished ? undefined : note);
  return { ok: "Closed." };
}

/* ---------- Staff note ---------- */

export async function saveReturnNote(_p: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const r = await load(text(fd.get("id")));
  if (!r) return { error: "Request not found" };
  const note = text(fd.get("note"), 300);
  await db.returnRequest.update({ where: { id: r.id }, data: { staffNote: note || null } });
  await logActivity(u.phone, "orders", "updated return note", { target: r.number, targetId: r.id, detail: note });
  revalidatePath(`/admin/returns/${r.id}`);
  return { ok: "Note saved." };
}
