"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { rupees } from "@/lib/core/money";
import { parseRupees } from "@/lib/inventory/purchasing";
import { CN_REASONS, CreditNoteError, issueCreditNote, type CnReason } from "@/lib/finance/creditNotes";
import type { FormResult } from "./orderActions";

/**
 * Manual credit note (e.g. a price correction after the invoice). Admins and managers only.
 * Issues the GST document only: money going back is recorded on the order's refund form.
 */
export async function issueManualCreditNote(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await requireStaff("reports");
  if (!u || u.mustChangePassword) return { error: "You don't have access to this area" };
  if (u.role !== "ADMIN" && u.role !== "MANAGER") return { error: "Only admins and managers can issue credit notes by hand" };

  const number = String(fd.get("order") ?? "").trim().toUpperCase();
  const order = await db.order.findUnique({ where: { number }, include: { items: true } });
  if (!order) return { error: `No order ${number || "with that number"}` };
  const reason = String(fd.get("reason") ?? "PRICE_ADJUSTMENT") as CnReason;
  if (!(CN_REASONS as readonly string[]).includes(reason)) return { error: "Choose a reason" };
  const note = String(fd.get("note") ?? "").trim().slice(0, 300);
  if (note.length < 5) return { error: "Write what the credit note is for (it is printed on the note)" };
  const mode = String(fd.get("mode") ?? "amount");

  const items: { orderItemId: string; qty: number }[] = [];
  if (mode === "items") {
    for (const it of order.items) {
      const raw = String(fd.get(`qty_${it.id}`) ?? "").trim();
      if (!raw) continue;
      const q = Number(raw);
      if (!Number.isInteger(q) || q < 0) return { error: `Quantity for ${it.productName} must be a whole number` };
      if (q > 0) items.push({ orderItemId: it.id, qty: q });
    }
    if (!items.length) return { error: "Enter how many of each item to credit" };
  }
  const amountRaw = parseRupees(fd.get("amount"));
  if (amountRaw === undefined) return { error: "Enter the amount in rupees, like 120 or 120.50" };
  if (mode === "amount" && !amountRaw) return { error: "Enter the amount to credit (GST included)" };
  const amountPaise = amountRaw ?? undefined;

  let cn;
  try {
    cn = await db.$transaction((tx) =>
      issueCreditNote(tx, {
        orderId: order.id, reason, note, createdBy: u.phone,
        items: items.length ? items : undefined,
        amountPaise,
        includeShipping: fd.get("includeShipping") === "on",
      }),
    );
  } catch (e) {
    if (e instanceof CreditNoteError) return { error: e.message };
    throw e;
  }
  if (!cn) return { error: "Nothing is left to credit on this invoice" };
  await db.orderEvent.create({ data: { orderId: order.id, status: order.status, actor: u.phone, note: `GST credit note ${cn.number} issued by hand for ${rupees(cn.totalPaise, { decimals: true })}: ${note}` } });
  await logActivity(u.phone, "reports", "issued credit note", { target: cn.number, targetId: cn.id, detail: `Order ${order.number} · ${reason} · ${rupees(cn.totalPaise, { decimals: true })} · ${note}` });
  revalidatePath("/admin/accounting");
  revalidatePath(`/admin/orders/${order.id}`);
  return { ok: `Credit note ${cn.number} issued for ${rupees(cn.totalPaise, { decimals: true })} (GST ${rupees(cn.taxPaise, { decimals: true })}).` };
}
