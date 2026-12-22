"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { checkLowStock } from "@/lib/inventory/stockAlerts";
import { executeRecall, liftRecallCore, sendRecallNotices } from "./(panel)/inventory/recall/recallCore";

export type InvResult = { error?: string; ok?: string };

async function guard() {
  const u = await requireStaff("inventory");
  if (!u) throw new Error("You don't have access to inventory");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

/** Per pack size: alert staff when sellable stock is at or below this many units. */
export async function setLowStockAt(_prev: InvResult | undefined, fd: FormData): Promise<InvResult> {
  const u = await guard();
  const id = String(fd.get("variantId") ?? "");
  const raw = String(fd.get("lowStockAt") ?? "").trim();
  const n = Number(raw);
  if (raw === "" || !Number.isInteger(n) || n < 0 || n > 100000) return { error: "Alert level must be a whole number from 0 to 100000" };
  const v = await db.variant.findUnique({ where: { id }, select: { sku: true, lowStockAt: true } });
  if (!v) return { error: "That pack size no longer exists" };
  if (v.lowStockAt === n) return { ok: "Saved" };
  await db.variant.update({ where: { id }, data: { lowStockAt: n } });
  await logActivity(u.phone, "inventory", "changed low-stock alert level", { target: v.sku, targetId: id, detail: `${v.lowStockAt} → ${n} units` });
  revalidatePath("/admin/inventory");
  revalidatePath("/admin");
  return { ok: "Saved" };
}

export async function sendStockAlertNow(_prev: InvResult | undefined, _fd: FormData): Promise<InvResult> {
  const u = await guard();
  try {
    const r = await checkLowStock({ force: true });
    if (!r.sent) {
      return r.reason === "nothing"
        ? { ok: "Nothing to report: no pack size is low and no batch is close to expiry." }
        : { error: "No one to send the alert to. Set LOW_STOCK_ALERT_PHONES or add active admin, manager or warehouse staff." };
    }
    await logActivity(u.phone, "inventory", "sent stock alert", { detail: `${r.low} low, ${r.expiring} expiring · ${r.recipients} recipients` });
    revalidatePath("/admin/inventory");
    return { ok: `Alert sent to ${r.recipients} ${r.recipients === 1 ? "person" : "people"}: ${r.low} low, ${r.expiring} expiring.` };
  } catch (e) {
    console.error("stock alert failed", e);
    return { error: "Couldn't send the alert. Please try again." };
  }
}

export async function recallBatch(_prev: InvResult | undefined, fd: FormData): Promise<InvResult> {
  const u = await guard();
  const batchId = String(fd.get("batchId") ?? "");
  const reason = String(fd.get("reason") ?? "").trim().slice(0, 500);
  const sendNotice = fd.get("notify") === "on";
  const template = String(fd.get("message") ?? "").trim();
  if (reason.length < 5) return { error: "Describe why this batch is being recalled (at least a few words)" };
  if (fd.get("confirm") !== "on") return { error: "Tick the box to confirm the recall" };
  if (sendNotice && template.length < 20) return { error: "The customer message is too short" };
  let summary;
  try {
    summary = await executeRecall(batchId, reason, u.phone);
  } catch (e) {
    return { error: msg(e) };
  }
  let notices = 0;
  if (sendNotice) {
    try {
      notices = await sendRecallNotices(batchId, template);
    } catch (e) {
      console.error("recall notices failed", e);
    }
  }
  const parts = [
    `${summary.quarantined} units quarantined`,
    summary.swapped.length && `${summary.swapped.length} unshipped order(s) moved to other batches`,
    summary.flagged.length && `${summary.flagged.length} order(s) flagged with no replacement stock (${summary.flagged.join(", ")})`,
    `${summary.received} delivered/shipped allocation(s) affected`,
    sendNotice && `${notices} customer notice(s) sent`,
  ].filter(Boolean);
  await logActivity(u.phone, "inventory", "recalled batch", { target: summary.batchNo, targetId: batchId, detail: `${reason} · ${parts.join(" · ")}` });
  revalidatePath("/admin/inventory");
  revalidatePath("/admin/inventory/recall");
  revalidatePath(`/admin/inventory/${batchId}`);
  return { ok: `Batch ${summary.batchNo} recalled: ${parts.join("; ")}.` };
}

export async function sendRecallNotice(_prev: InvResult | undefined, fd: FormData): Promise<InvResult> {
  const u = await guard();
  const batchId = String(fd.get("batchId") ?? "");
  const template = String(fd.get("message") ?? "").trim();
  if (template.length < 20) return { error: "The customer message is too short" };
  const batch = await db.batch.findUnique({ where: { id: batchId }, select: { batchNo: true, recalledAt: true } });
  if (!batch) return { error: "That batch no longer exists" };
  if (!batch.recalledAt) return { error: "Recall the batch before messaging customers" };
  try {
    const n = await sendRecallNotices(batchId, template);
    await logActivity(u.phone, "inventory", "sent recall notices", { target: batch.batchNo, targetId: batchId, detail: `${n} customers` });
    return { ok: n ? `Notice sent to ${n} customer order(s).` : "No customers have received units from this batch." };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Admins only. Stock is not put back automatically: staff count the batch and adjust it. */
export async function liftRecall(_prev: InvResult | undefined, fd: FormData): Promise<InvResult> {
  const u = await guard();
  if (u.role !== "ADMIN") return { error: "Only an admin can lift a recall" };
  const batchId = String(fd.get("batchId") ?? "");
  const note = String(fd.get("note") ?? "").trim().slice(0, 300);
  if (note.length < 5) return { error: "Explain why the recall is being lifted (e.g. lab report reference)" };
  try {
    const b = await liftRecallCore(batchId, note, u.phone);
    await logActivity(u.phone, "inventory", "lifted batch recall", { target: b.batchNo, targetId: batchId, detail: note });
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath("/admin/inventory");
  revalidatePath("/admin/inventory/recall");
  revalidatePath(`/admin/inventory/${batchId}`);
  return { ok: "Recall lifted. Count the batch and use Inventory → Update to put good stock back on sale." };
}
