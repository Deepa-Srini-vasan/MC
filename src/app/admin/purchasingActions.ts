"use server";

import { revalidatePath } from "next/cache";
import { chosenWarehouse } from "@/lib/inventory/warehouses";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { normalisePhone, requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { validateGstin, GST_STATE_CODES } from "@/lib/finance/gstin";
import { notify } from "@/lib/messaging/notify";
import { getStoreContent } from "@/lib/content/storeContent";
import {
  BATCH_RE, GST_RATES, MAX_LINES, MAX_PAISE, PAYMENT_METHODS, PO_UNITS, RECEIPT_ACTION,
  addDays, canHandleSupplierMoney, fmtDay, istDate, lineAmounts, nextPoNumber, parseRupees, poTotals, poWhatsAppText,
  receiptDetailPrefix, startOfTodayIst,
} from "@/lib/inventory/purchasing";

type Result = { error?: string; ok?: string };

async function guard() {
  const u = await requireStaff("inventory");
  if (!u) throw new Error("You don't have access to purchasing");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

/** Thrown inside a transaction to roll it back with a message for the user. */
class UserError extends Error {}

const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const r2 = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const STATES = new Set(Object.values(GST_STATE_CODES));

function revalidateAll(supplierId?: string, poId?: string) {
  revalidatePath("/admin/suppliers");
  revalidatePath("/admin/purchase-orders");
  if (supplierId) revalidatePath(`/admin/suppliers/${supplierId}`);
  if (poId) revalidatePath(`/admin/purchase-orders/${poId}`);
}

/* ---------------- Suppliers ---------------- */

export async function saveSupplier(_prev: Result | undefined, fd: FormData): Promise<Result> {
  const u = await guard();
  const id = str(fd, "id", 40);
  const name = str(fd, "name", 120);
  const contactName = str(fd, "contactName", 80);
  const phoneRaw = str(fd, "phone", 20);
  const email = str(fd, "email", 120).toLowerCase();
  const gstinRaw = str(fd, "gstin", 20).toUpperCase().replace(/\s/g, "");
  const line1 = str(fd, "line1", 200);
  const city = str(fd, "city", 80);
  let state = str(fd, "state", 60);
  const pincode = str(fd, "pincode", 10);
  const daysRaw = str(fd, "paymentDays", 5) || "0";
  const notes = str(fd, "notes", 1000);
  const finance = canHandleSupplierMoney(u.role);
  const bankDetails = str(fd, "bankDetails", 500);

  if (name.length < 2) return { error: "Enter the supplier's name" };
  const phone = phoneRaw ? normalisePhone(phoneRaw) : null;
  if (phoneRaw && !phone) return { error: "Phone must be a 10-digit Indian mobile number (starting 6–9)" };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "That email address doesn't look right" };
  let gstin: string | null = null;
  if (gstinRaw) {
    const g = validateGstin(gstinRaw);
    if (!g.ok) return { error: g.error };
    gstin = gstinRaw;
    if (!state) state = g.state;
    else if (state !== g.state) return { error: `The GSTIN is registered in ${g.state}, but the state chosen is ${state}. Fix one of them.` };
  }
  if (state && !STATES.has(state)) return { error: "Choose the supplier's state from the list" };
  if (pincode && !/^[1-9]\d{5}$/.test(pincode)) return { error: "PIN code must be 6 digits" };
  const paymentDays = Number(daysRaw);
  if (!Number.isInteger(paymentDays) || paymentDays < 0 || paymentDays > 365) return { error: "Payment terms must be 0 to 365 days (0 = pay on delivery)" };
  if (gstin) {
    const dup = await db.supplier.findFirst({ where: { gstin, ...(id ? { id: { not: id } } : {}) }, select: { name: true } });
    if (dup) return { error: `Another supplier (${dup.name}) already has this GSTIN` };
  }

  const data = {
    name, contactName: contactName || null, phone, email: email || null, gstin, line1: line1 || null, city: city || null,
    state: state || null, pincode: pincode || null, paymentDays, notes: notes || null,
    // Only admins and managers can see or change bank details; others leave them untouched.
    ...(finance ? { bankDetails: bankDetails || null } : {}),
  };
  let savedId = id;
  if (id) {
    const before = await db.supplier.findUnique({ where: { id }, select: { id: true } });
    if (!before) return { error: "That supplier no longer exists" };
    await db.supplier.update({ where: { id }, data });
    await logActivity(u.phone, "purchasing", "updated supplier", { target: name, targetId: id });
  } else {
    const s = await db.supplier.create({ data });
    savedId = s.id;
    await logActivity(u.phone, "purchasing", "added supplier", { target: name, targetId: s.id, detail: [gstin, state, `${paymentDays} days credit`].filter(Boolean).join(" · ") });
  }
  revalidateAll(savedId);
  redirect(`/admin/suppliers/${savedId}`);
}

export async function setSupplierActive(fd: FormData) {
  const u = await guard();
  const id = str(fd, "id", 40);
  const active = fd.get("active") === "1";
  const s = await db.supplier.update({ where: { id }, data: { isActive: active } });
  await logActivity(u.phone, "purchasing", active ? "reactivated supplier" : "deactivated supplier", { target: s.name, targetId: id });
  revalidateAll(id);
}

/* ---------------- Supplier payments (admin / manager) ---------------- */

export async function recordSupplierPayment(_prev: Result | undefined, fd: FormData): Promise<Result> {
  const u = await guard();
  if (!canHandleSupplierMoney(u.role)) return { error: "Only admins and managers can record supplier payments" };
  const supplierId = str(fd, "supplierId", 40);
  const poId = str(fd, "poId", 40) || null;
  const amount = parseRupees(fd.get("amount"));
  const method = str(fd, "method", 10);
  const reference = str(fd, "reference", 80);
  const paidAt = istDate(fd.get("paidAt"));
  if (!amount || amount <= 0) return { error: "Enter the amount paid, like 12500 or 12500.50" };
  if (amount > MAX_PAISE) return { error: "That amount is too large for one payment. Check the figure." };
  if (!PAYMENT_METHODS[method]) return { error: "Choose how it was paid" };
  if (!reference) return { error: "Enter a reference: UTR, cheque number or receipt number" };
  if (!paidAt) return { error: "Enter the payment date" };
  if (paidAt > new Date()) return { error: "Payment date can't be in the future" };

  let label = "";
  try {
    await db.$transaction(async (tx) => {
      const s = await tx.supplier.findUnique({ where: { id: supplierId }, select: { name: true } });
      if (!s) throw new UserError("That supplier no longer exists");
      label = s.name;
      if (poId) {
        const po = await tx.purchaseOrder.findUnique({ where: { id: poId }, select: { supplierId: true, number: true, status: true, totalPaise: true, paidPaise: true } });
        if (!po || po.supplierId !== supplierId) throw new UserError("That purchase order isn't from this supplier");
        if (po.status === "CANCELLED" || po.status === "DRAFT") throw new UserError(`${po.number} is ${po.status === "DRAFT" ? "still a draft" : "cancelled"}; record the payment on account instead`);
        const left = po.totalPaise - po.paidPaise;
        if (amount > left) throw new UserError(`${po.number} has only ${r2(Math.max(0, left))} left to pay. Record the extra on account (no PO).`);
        await tx.purchaseOrder.update({ where: { id: poId }, data: { paidPaise: { increment: amount } } });
        label += ` · ${po.number}`;
      }
      await tx.supplierPayment.create({ data: { supplierId, poId, amountPaise: amount, method, reference, paidAt, recordedBy: u.phone } });
    });
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
  await logActivity(u.phone, "purchasing", "recorded supplier payment", { target: label, targetId: supplierId, detail: `${r2(amount)} by ${PAYMENT_METHODS[method]} · ref ${reference} · ${fmtDay(paidAt)}` });
  revalidateAll(supplierId, poId ?? undefined);
  return { ok: `Payment of ${r2(amount)} recorded` };
}

export async function deleteSupplierPayment(fd: FormData) {
  const u = await guard();
  if (!canHandleSupplierMoney(u.role)) throw new Error("Only admins and managers can remove supplier payments");
  const id = str(fd, "id", 40);
  const p = await db.$transaction(async (tx) => {
    const pay = await tx.supplierPayment.findUnique({ where: { id }, include: { supplier: { select: { name: true } }, po: { select: { number: true } } } });
    if (!pay) return null;
    if (pay.poId) await tx.purchaseOrder.update({ where: { id: pay.poId }, data: { paidPaise: { decrement: pay.amountPaise } } });
    await tx.supplierPayment.delete({ where: { id } });
    return pay;
  });
  if (!p) return;
  await logActivity(u.phone, "purchasing", "removed supplier payment", { target: p.supplier.name, targetId: p.supplierId, detail: `${r2(p.amountPaise)} · ref ${p.reference}${p.po ? ` · ${p.po.number}` : ""}` });
  revalidateAll(p.supplierId, p.poId ?? undefined);
}

/* ---------------- Purchase orders ---------------- */

type LineInput = { variantId?: string | null; description?: string; unit?: string; qty?: unknown; unitCost?: unknown; gstRatePct?: unknown; hsnCode?: string };

export async function savePurchaseOrder(_prev: Result | undefined, fd: FormData): Promise<Result> {
  const u = await guard();
  const id = str(fd, "id", 40);
  const supplierId = str(fd, "supplierId", 40);
  const expectedAt = istDate(fd.get("expectedAt"));
  const notes = str(fd, "notes", 1000);
  const freight = parseRupees(fd.get("freight"));
  if (!supplierId) return { error: "Choose a supplier" };
  if (expectedAt === undefined) return { error: "Expected delivery date isn't a valid date" };
  if (freight === undefined) return { error: "Freight must be an amount in rupees, like 500 or 500.50" };
  let raw: LineInput[];
  try {
    raw = JSON.parse(String(fd.get("lines") ?? "[]"));
    if (!Array.isArray(raw)) throw new Error();
  } catch {
    return { error: "The lines could not be read. Reload the page and try again." };
  }
  if (!raw.length) return { error: "Add at least one line" };
  if (raw.length > MAX_LINES) return { error: `A purchase order can have up to ${MAX_LINES} lines` };

  const supplier = await db.supplier.findUnique({ where: { id: supplierId }, select: { id: true, name: true, isActive: true } });
  if (!supplier) return { error: "That supplier no longer exists" };
  const variantIds = raw.map((l) => l.variantId).filter((v): v is string => typeof v === "string" && !!v);
  const variants = new Map(
    (await db.variant.findMany({ where: { id: { in: variantIds } }, include: { product: { select: { name: true, hsnCode: true } } } })).map((v) => [v.id, v]),
  );

  const lines: { variantId: string | null; description: string; unit: string; qty: number; unitCostPaise: number; gstRatePct: number; hsnCode: string | null }[] = [];
  const seenVariant = new Set<string>();
  for (const [n, l] of raw.entries()) {
    const at = `Line ${n + 1}`;
    if (l.variantId === "") return { error: `${at}: choose a pack size` };
    const qty = Number(l.qty);
    const cost = parseRupees(l.unitCost);
    const gst = Number(l.gstRatePct);
    const hsn = String(l.hsnCode ?? "").trim();
    if (!Number.isInteger(qty) || qty <= 0 || qty > 1_000_000) return { error: `${at}: quantity must be a whole number from 1 to 10,00,000` };
    if (cost == null || cost === undefined || cost <= 0) return { error: `${at}: enter the unit cost before GST, like 42.50` };
    if (qty * cost > MAX_PAISE) return { error: `${at}: the line value is over ₹1 crore. Check the quantity and cost.` };
    if (!GST_RATES.includes(gst)) return { error: `${at}: GST must be 0, 5, 12, 18 or 28%` };
    if (hsn && !/^\d{4,8}$/.test(hsn)) return { error: `${at}: HSN code must be 4 to 8 digits` };
    if (l.variantId) {
      const v = variants.get(l.variantId);
      if (!v) return { error: `${at}: that pack size no longer exists` };
      if (seenVariant.has(v.id)) return { error: `${v.product.name} ${v.label} is on the order twice. Combine the lines.` };
      seenVariant.add(v.id);
      lines.push({ variantId: v.id, description: `${v.product.name} · ${v.label}`, unit: "units", qty, unitCostPaise: cost, gstRatePct: gst, hsnCode: hsn || v.product.hsnCode });
    } else {
      const description = String(l.description ?? "").trim().slice(0, 160);
      const unit = String(l.unit ?? "units");
      if (description.length < 2) return { error: `${at}: describe the item (for example “Ragi flour, 25 kg bags”)` };
      if (!PO_UNITS.includes(unit)) return { error: `${at}: choose a unit` };
      lines.push({ variantId: null, description, unit, qty, unitCostPaise: cost, gstRatePct: gst, hsnCode: hsn || null });
    }
  }
  const totals = poTotals(lines, freight ?? 0);

  let poId = id;
  let number = "";
  try {
    await db.$transaction(async (tx) => {
      if (id) {
        const po = await tx.purchaseOrder.findUnique({ where: { id }, select: { status: true, number: true } });
        if (!po) throw new UserError("That purchase order no longer exists");
        if (po.status !== "DRAFT") throw new UserError(`${po.number} has been sent, so it can't be edited. Cancel it and raise a new one if it must change.`);
        number = po.number;
        await tx.purchaseOrderItem.deleteMany({ where: { poId: id } });
        await tx.purchaseOrder.update({ where: { id }, data: { supplierId, expectedAt, notes: notes || null, ...totals, items: { create: lines } } });
      } else {
        if (!supplier.isActive) throw new UserError(`${supplier.name} is deactivated. Reactivate the supplier first.`);
        number = await nextPoNumber(tx);
        const po = await tx.purchaseOrder.create({ data: { number, supplierId, expectedAt, notes: notes || null, ...totals, createdBy: u.phone, items: { create: lines } } });
        poId = po.id;
      }
    });
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
  await logActivity(u.phone, "purchasing", id ? "updated purchase order" : "created purchase order", {
    target: number, targetId: poId, detail: `${supplier.name} · ${lines.length} line${lines.length === 1 ? "" : "s"} · ${r2(totals.totalPaise)}`,
  });
  revalidateAll(supplierId, poId);
  redirect(`/admin/purchase-orders/${poId}`);
}

export async function deleteDraftPO(fd: FormData) {
  const u = await guard();
  const id = str(fd, "id", 40);
  const po = await db.purchaseOrder.findUnique({ where: { id }, select: { status: true, number: true, supplierId: true, _count: { select: { payments: true } } } });
  if (!po) redirect("/admin/purchase-orders");
  if (po.status !== "DRAFT") throw new Error("Only draft purchase orders can be deleted; cancel a sent one instead");
  if (po._count.payments) throw new Error("This draft has payments recorded against it; remove them first");
  await db.purchaseOrder.delete({ where: { id } });
  await logActivity(u.phone, "purchasing", "deleted draft purchase order", { target: po.number, targetId: id });
  revalidateAll(po.supplierId);
  redirect("/admin/purchase-orders");
}

async function setStatus(id: string, from: string[], to: string, extra: Record<string, unknown> = {}) {
  return db.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, select: { status: true, number: true, supplierId: true } });
    if (!po) throw new UserError("That purchase order no longer exists");
    if (!from.includes(po.status)) throw new UserError(`${po.number} is ${po.status.toLowerCase().replace("_", " ")}, so it can't be changed that way`);
    await tx.purchaseOrder.update({ where: { id }, data: { status: to, ...extra } });
    return po;
  });
}

export async function changePOStatus(_prev: Result | undefined, fd: FormData): Promise<Result> {
  const u = await guard();
  const id = str(fd, "id", 40);
  const op = str(fd, "op", 20);
  const plan: Record<string, { from: string[]; to: string; verb: string; extra?: Record<string, unknown> }> = {
    send: { from: ["DRAFT"], to: "SENT", verb: "marked purchase order sent", extra: { sentAt: new Date() } },
    cancel: { from: ["DRAFT", "SENT"], to: "CANCELLED", verb: "cancelled purchase order" },
    close: { from: ["RECEIVED", "PARTLY_RECEIVED"], to: "CLOSED", verb: "closed purchase order" },
  };
  const p = plan[op];
  if (!p) return { error: "Unknown action" };
  try {
    if (op === "cancel") {
      const paid = await db.supplierPayment.count({ where: { poId: id } });
      if (paid) return { error: "Payments are recorded against this PO. Remove them (or move them on account) before cancelling." };
    }
    const po = await setStatus(id, p.from, p.to, p.extra);
    await logActivity(u.phone, "purchasing", p.verb, { target: po.number, targetId: id });
    revalidateAll(po.supplierId, id);
    return { ok: op === "send" ? "Marked as sent" : op === "cancel" ? "Purchase order cancelled" : "Purchase order closed" };
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}

/** Sends a text summary of the PO to the supplier on WhatsApp (the PO page itself is staff-only). Marks a draft as sent. */
export async function sendPOWhatsApp(_prev: Result | undefined, fd: FormData): Promise<Result> {
  const u = await guard();
  const id = str(fd, "id", 40);
  const po = await db.purchaseOrder.findUnique({ where: { id }, include: { supplier: true, items: true } });
  if (!po) return { error: "That purchase order no longer exists" };
  if (!["DRAFT", "SENT", "PARTLY_RECEIVED"].includes(po.status)) return { error: "Only draft or open purchase orders can be sent" };
  if (!po.supplier.phone) return { error: `Add a mobile number for ${po.supplier.name} first` };
  const c = await getStoreContent();
  const deliverTo = `MM Nutri Foodzee Pvt Ltd, ${c.address}${c.phone ? ` · ${c.phone}` : ""}`;
  await notify("WHATSAPP", po.supplier.phone, "purchase_order", poWhatsAppText(po, deliverTo));
  if (po.status === "DRAFT") await db.purchaseOrder.update({ where: { id }, data: { status: "SENT", sentAt: new Date() } });
  await logActivity(u.phone, "purchasing", "sent purchase order by WhatsApp", { target: po.number, targetId: id, detail: `to ${po.supplier.name} · ${po.supplier.phone}` });
  revalidateAll(po.supplierId, id);
  return { ok: `Sent to ${po.supplier.phone} on WhatsApp${po.status === "DRAFT" ? " and marked as sent" : ""}` };
}

/* ---------------- Receiving ---------------- */

export async function receivePO(_prev: Result | undefined, fd: FormData): Promise<Result> {
  const u = await guard();
  const id = str(fd, "id", 40);
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const variantIds: string[] = [];
  let number = "";
  let supplierId = "";
  let valuePaise = 0;
  let summary: string[] = [];
  let status = "";
  try {
    let warehouseId: string;
    try { warehouseId = await chosenWarehouse(fd); } catch (e) { return { error: (e as Error).message }; }
    await db.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { supplier: { select: { paymentDays: true } }, items: { include: { variant: { select: { id: true, sku: true, product: { select: { shelfLifeDays: true } } } } } } },
      });
      if (!po) throw new UserError("That purchase order no longer exists");
      if (!["SENT", "PARTLY_RECEIVED"].includes(po.status)) throw new UserError(po.status === "DRAFT" ? "Mark the purchase order as sent before receiving goods" : `${po.number} is ${po.status.toLowerCase().replace("_", " ")}; nothing more can be received`);
      number = po.number;
      supplierId = po.supplierId;
      const seen = new Set<string>();
      summary = [];
      for (const [n, item] of po.items.entries()) {
        const raw = str(fd, `qty_${item.id}`, 10);
        if (!raw || raw === "0") continue;
        const qty = Number(raw);
        const at = `Line ${n + 1} (${item.description})`;
        const left = item.qty - item.receivedQty;
        if (!Number.isInteger(qty) || qty < 0) throw new UserError(`${at}: quantity received must be a whole number`);
        if (qty > left) throw new UserError(`${at}: only ${left} ${item.unit} still to come; you entered ${qty}. If the supplier sent extra, raise a new PO for it.`);
        if (item.variantId && item.variant) {
          const batchNo = str(fd, `batch_${item.id}`, 60).toUpperCase().replace(/\s+/g, " ");
          const mfgS = str(fd, `mfg_${item.id}`, 10);
          const expS = str(fd, `exp_${item.id}`, 10);
          if (!batchNo) throw new UserError(`${at}: enter the batch number printed on the pack`);
          if (!BATCH_RE.test(batchNo)) throw new UserError(`${at}: batch number can only use letters, numbers, spaces and / . - _ (up to 40 characters)`);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(mfgS)) throw new UserError(`${at}: enter the manufacture date`);
          const mfg = new Date(mfgS);
          const exp = /^\d{4}-\d{2}-\d{2}$/.test(expS) ? new Date(expS) : addDays(mfg, item.variant.product.shelfLifeDays);
          if (isNaN(+mfg) || isNaN(+exp)) throw new UserError(`${at}: the dates aren't valid`);
          if (+mfg > todayUtc + 86_400_000) throw new UserError(`${at}: the manufacture date is in the future`);
          if (exp <= mfg) throw new UserError(`${at}: expiry date must be after the manufacture date`);
          if (+exp <= todayUtc) throw new UserError(`${at}: batch ${batchNo} has already expired; don't receive it into stock`);
          const key = `${item.variantId}|${batchNo}`;
          if (seen.has(key)) throw new UserError(`${at}: batch ${batchNo} is entered twice`);
          seen.add(key);
          if (await tx.batch.findFirst({ where: { variantId: item.variantId, batchNo, warehouseId }, select: { id: true } })) {
            throw new UserError(`${at}: batch ${batchNo} is already recorded for ${item.variant.sku}. Use a different batch number, or adjust the existing batch on the Inventory page.`);
          }
          const b = await tx.batch.create({
            data: { variantId: item.variantId, batchNo, mfgDate: mfg, expiryDate: exp, qtyReceived: qty, qtyOnHand: qty, costPaise: item.unitCostPaise, purchaseOrderItemId: item.id, warehouseId },
          });
          await tx.stockMovement.create({ data: { batchId: b.id, qty, reason: "RECEIVE", actor: u.phone, note: po.number } });
          variantIds.push(item.variantId);
          summary.push(`${qty} × ${item.variant.sku} batch ${batchNo}`);
        } else {
          summary.push(`${qty} ${item.unit} ${item.description}`);
        }
        await tx.purchaseOrderItem.update({ where: { id: item.id }, data: { receivedQty: { increment: qty } } });
        item.receivedQty += qty;
        valuePaise += lineAmounts(qty, item.unitCostPaise, item.gstRatePct).total;
      }
      if (!summary.length) throw new UserError("Enter the quantity received for at least one line");
      const firstReceipt = po.status === "SENT";
      if (firstReceipt && po.freightPaise) valuePaise += po.freightPaise;
      status = po.items.every((i) => i.receivedQty >= i.qty) ? "RECEIVED" : "PARTLY_RECEIVED";
      await tx.purchaseOrder.update({
        where: { id },
        // Provisional due date from the first delivery; replaced when the supplier's invoice is entered.
        data: { status, ...(po.dueDate ? {} : { dueDate: addDays(startOfTodayIst(), po.supplier.paymentDays) }) },
      });
    });
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
  if (variantIds.length) void import("@/lib/catalog/backInStock").then((m) => m.kickBackInStock(variantIds)); // tell shoppers waiting for these packs
  // The detail starts with the value so the purchasing page can total receipts per month.
  await logActivity(u.phone, "purchasing", RECEIPT_ACTION, { target: number, targetId: id, detail: `${receiptDetailPrefix(valuePaise)} · ${summary.join("; ")}` });
  revalidateAll(supplierId, id);
  revalidatePath("/admin/inventory");
  return { ok: `Received ${summary.length} line${summary.length === 1 ? "" : "s"}. ${status === "RECEIVED" ? "Everything on this PO has now arrived." : "More is still to come."}` };
}

/* ---------------- Supplier invoice ---------------- */

export async function savePOInvoice(_prev: Result | undefined, fd: FormData): Promise<Result> {
  const u = await guard();
  const id = str(fd, "id", 40);
  const invoiceNo = str(fd, "invoiceNo", 40);
  const invoiceDate = istDate(fd.get("invoiceDate"));
  if (!invoiceNo) return { error: "Enter the supplier's invoice number" };
  if (!invoiceDate) return { error: "Enter the invoice date" };
  if (invoiceDate > new Date()) return { error: "Invoice date can't be in the future" };
  const po = await db.purchaseOrder.findUnique({ where: { id }, include: { supplier: { select: { paymentDays: true, name: true } } } });
  if (!po) return { error: "That purchase order no longer exists" };
  if (["DRAFT", "CANCELLED"].includes(po.status)) return { error: "Enter the invoice once the order has been sent and goods are arriving" };
  const dueDate = addDays(invoiceDate, po.supplier.paymentDays);
  await db.purchaseOrder.update({ where: { id }, data: { invoiceNo, invoiceDate, dueDate } });
  await logActivity(u.phone, "purchasing", "entered supplier invoice", { target: po.number, targetId: id, detail: `${po.supplier.name} invoice ${invoiceNo} dated ${fmtDay(invoiceDate)} · due ${fmtDay(dueDate)}` });
  revalidateAll(po.supplierId, id);
  return { ok: `Invoice saved. Payment due ${fmtDay(dueDate)}.` };
}
