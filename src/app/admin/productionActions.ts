"use server";

import { revalidatePath } from "next/cache";
import { chosenWarehouse } from "@/lib/inventory/warehouses";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { BATCH_RE, istDate, parseRupees } from "@/lib/inventory/purchasing";
import { OPEN_RUN_STATUSES, RUN_LIMITS, RUN_STATUS_LABEL, addDaysUtc, nextRunNumber } from "@/lib/inventory/production";

type Result = { error?: string; ok?: string };

/** Thrown to stop with a message for the user (also rolls back a transaction). */
class UserError extends Error {}

async function guard() {
  const u = await requireStaff("inventory");
  if (!u) throw new UserError("You don't have access to inventory");
  if (u.mustChangePassword) throw new UserError("Set your own password first");
  return u;
}

const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const fail = (e: unknown): Result => {
  if (e instanceof UserError) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong. Please try again." };
};
const refresh = (runId?: string) => {
  revalidatePath("/admin/production");
  if (runId) revalidatePath(`/admin/production/${runId}`);
  revalidatePath("/admin/inventory");
};

/** New run from the plan: fields qty_<variantId> (blank or 0 = not in this run). */
export async function createProductionRun(_: Result | undefined, fd: FormData): Promise<Result> {
  let runId = "";
  try {
    const u = await guard();
    const lines: { variantId: string; plannedQty: number }[] = [];
    for (const [k, v] of fd.entries()) {
      if (!k.startsWith("qty_")) continue;
      const raw = String(v).trim();
      if (!raw || raw === "0") continue;
      const qty = Number(raw);
      if (!Number.isInteger(qty) || qty < 0 || qty > RUN_LIMITS.maxQty) return { error: "Quantities must be whole numbers (or leave them empty)." };
      lines.push({ variantId: k.slice(4), plannedQty: qty });
    }
    if (!lines.length) return { error: "Enter a quantity for at least one pack." };
    if (lines.length > RUN_LIMITS.maxLines) return { error: `At most ${RUN_LIMITS.maxLines} packs in one run.` };
    const known = await db.variant.findMany({ where: { id: { in: lines.map((l) => l.variantId) } }, select: { id: true } });
    if (known.length !== lines.length) return { error: "A pack size was removed. Reload the page and try again." };
    const plannedFor = istDate(fd.get("plannedFor"));
    if (plannedFor === undefined) return { error: "Enter a valid production date, or leave it empty." };
    const notes = str(fd, "notes", RUN_LIMITS.notesMax) || null;
    const run = await db.$transaction(async (tx) => tx.productionRun.create({
      data: { number: await nextRunNumber(tx), plannedFor, notes, createdBy: u.phone, items: { create: lines } },
    }));
    runId = run.id;
    const units = lines.reduce((t, l) => t + l.plannedQty, 0);
    await logActivity(u.phone, "inventory", "planned a production run", { target: run.number, targetId: run.id, detail: `${lines.length} pack(s), ${units} units` });
    refresh();
  } catch (e) {
    return fail(e);
  }
  redirect(`/admin/production/${runId}`);
}

/** Start, finish or cancel a run. */
export async function setProductionRunStatus(_: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const to = str(fd, "status");
    const run = await db.productionRun.findUnique({ where: { id }, include: { items: { select: { producedQty: true } } } });
    if (!run) return { error: "This run no longer exists." };
    if (!OPEN_RUN_STATUSES.includes(run.status)) return { error: `This run is already ${RUN_STATUS_LABEL[run.status].toLowerCase()}.` };
    const produced = run.items.reduce((t, i) => t + i.producedQty, 0);
    if (to === "IN_PRODUCTION") {
      if (run.status !== "PLANNED") return { error: "Already in production." };
      await db.productionRun.update({ where: { id }, data: { status: to, startedAt: new Date() } });
    } else if (to === "DONE") {
      if (!produced) return { error: "Nothing has been received from this run yet. Receive what was made, or cancel the run." };
      await db.productionRun.update({ where: { id }, data: { status: to, doneAt: new Date() } });
    } else if (to === "CANCELLED") {
      if (produced) return { error: "Stock from this run is already received, so it can't be cancelled. Mark it done instead." };
      await db.productionRun.update({ where: { id }, data: { status: to } });
    } else return { error: "Unknown status." };
    await logActivity(u.phone, "inventory", `marked a production run ${RUN_STATUS_LABEL[to].toLowerCase()}`, { target: run.number, targetId: id });
    refresh(id);
    return { ok: `${run.number} is now ${RUN_STATUS_LABEL[to].toLowerCase()}.` };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Receives finished packs from a run line into stock as a new batch (expiry = made on + the product's shelf
 * life), with a RECEIVE entry in the stock ledger. A planned run moves to In production; when every line has
 * reached its planned quantity, the run is marked done.
 */
export async function receiveProduction(_: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const itemId = str(fd, "itemId");
    const qty = Number(str(fd, "qty"));
    const batchNo = str(fd, "batchNo", 40).toUpperCase();
    const mfg = istDate(fd.get("mfgDate"));
    const costPaise = parseRupees(fd.get("cost"));
    if (!Number.isInteger(qty) || qty <= 0 || qty > RUN_LIMITS.maxQty) return { error: "Enter how many packs were made (a whole number)." };
    if (!BATCH_RE.test(batchNo)) return { error: "Enter a batch number: letters, numbers, - / . or _." };
    if (!mfg) return { error: "Enter the date the batch was made." };
    if (+mfg > Date.now() + 86_400_000) return { error: "The made-on date can't be in the future." };
    if (costPaise === undefined || costPaise === 0) return { error: "Cost per pack must be an amount above ₹0, or leave it empty." };

    const item = await db.productionRunItem.findUnique({
      where: { id: itemId },
      include: { run: true, variant: { select: { id: true, sku: true, product: { select: { shelfLifeDays: true } } } } },
    });
    if (!item) return { error: "This line no longer exists. Reload the page." };
    if (!OPEN_RUN_STATUSES.includes(item.run.status)) return { error: `This run is ${RUN_STATUS_LABEL[item.run.status].toLowerCase()}; open runs only.` };
    const expiry = addDaysUtc(mfg, Math.max(1, item.variant.product.shelfLifeDays));
    if (+expiry <= Date.now()) return { error: "A batch made on that date has already expired. Check the date." };

    let warehouseId: string;
    try { warehouseId = await chosenWarehouse(fd); } catch (e) { return { error: (e as Error).message }; }
    const runDone = await db.$transaction(async (tx) => {
      if (await tx.batch.findFirst({ where: { variantId: item.variantId, batchNo, warehouseId } })) {
        throw new UserError(`Batch ${batchNo} is already recorded for ${item.variant.sku}. Use a different batch number.`);
      }
      const b = await tx.batch.create({
        data: { variantId: item.variantId, batchNo, mfgDate: mfg, expiryDate: expiry, qtyReceived: qty, qtyOnHand: qty, costPaise, productionItemId: item.id, warehouseId },
      });
      await tx.stockMovement.create({ data: { batchId: b.id, qty, reason: "RECEIVE", actor: u.phone, note: `Production ${item.run.number}${costPaise ? ` · cost ₹${(costPaise / 100).toFixed(2)} per pack` : ""}` } });
      await tx.productionRunItem.update({ where: { id: item.id }, data: { producedQty: { increment: qty } } });
      const lines = await tx.productionRunItem.findMany({ where: { runId: item.runId }, select: { plannedQty: true, producedQty: true } });
      const done = lines.every((l) => l.producedQty >= l.plannedQty);
      await tx.productionRun.update({
        where: { id: item.runId },
        data: done ? { status: "DONE", doneAt: new Date(), startedAt: item.run.startedAt ?? new Date() } : item.run.status === "PLANNED" ? { status: "IN_PRODUCTION", startedAt: new Date() } : {},
      });
      return done;
    });
    void import("@/lib/catalog/backInStock").then((m) => m.kickBackInStock([item.variantId])); // tell shoppers waiting for this pack
    await logActivity(u.phone, "inventory", "received batch", { target: batchNo, targetId: item.runId, detail: `${qty} units of ${item.variant.sku} from production ${item.run.number}` });
    refresh(item.runId);
    return { ok: `Batch ${batchNo} received: ${qty} units, best before ${expiry.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}.${runDone ? ` ${item.run.number} is complete.` : ""}` };
  } catch (e) {
    return fail(e);
  }
}
