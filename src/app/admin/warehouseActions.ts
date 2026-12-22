"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { INDIAN_STATES } from "@/lib/core/indianStates";
import { codeProblem, MAIN_WAREHOUSE_ID, parseStates, receivedQty, transferProblems, WH_LIMITS, type TransferLine } from "@/lib/inventory/warehouseRules";
import { ensureMainWarehouse, findBatchIn, nextTransferNumber } from "@/lib/inventory/warehouses";

type Result = { error?: string; ok?: string };
class UserError extends Error {}

async function guard() {
  const u = await requireStaff("inventory");
  if (!u) throw new UserError("You don't have access to inventory");
  if (u.mustChangePassword) throw new UserError("Set your own password first");
  return u;
}

const msg = (e: unknown) => (e instanceof UserError ? e.message : (console.error(e), "Something went wrong. Please try again."));
const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);

function revalidate(transferId?: string) {
  revalidatePath("/admin/warehouses");
  revalidatePath("/admin/warehouses/transfers");
  if (transferId) revalidatePath(`/admin/warehouses/transfers/${transferId}`);
  revalidatePath("/admin/inventory");
}

/* ---------------- Warehouses ---------------- */

export async function saveWarehouse(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    await ensureMainWarehouse();
    const id = str(fd, "id", 40);
    const code = str(fd, "code", 8).toUpperCase();
    const name = str(fd, "name", WH_LIMITS.name);
    const pincode = str(fd, "pincode", 6);
    const phone = str(fd, "phone", 10);
    const sortOrder = Number(str(fd, "sortOrder", 4) || "0");
    const isActive = fd.get("isActive") === "on";
    const known = new Map(INDIAN_STATES.map((s) => [s.toLowerCase(), s]));
    const states = parseStates(fd.getAll("states").map(String).join(","));
    const unknown = states.filter((s) => !known.has(s.toLowerCase()));
    const cp = codeProblem(code);
    if (cp) return { error: cp };
    if (!name) return { error: "Enter the warehouse name" };
    if (pincode && !/^[1-9]\d{5}$/.test(pincode)) return { error: "Pincode must be 6 digits" };
    if (phone && !/^[6-9]\d{9}$/.test(phone)) return { error: "Phone must be a 10-digit mobile number" };
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 999) return { error: "Order must be a whole number from 0 to 999" };
    if (unknown.length) return { error: `Unknown state: ${unknown.join(", ")}` };
    const clash = await db.warehouse.findUnique({ where: { code }, select: { id: true } });
    if (clash && clash.id !== id) return { error: `Code ${code} is already used by another warehouse` };

    const data = {
      code, name, sortOrder,
      address: str(fd, "address", WH_LIMITS.address) || null,
      city: str(fd, "city", WH_LIMITS.city) || null,
      pincode: pincode || null,
      phone: phone || null,
      states: states.map((s) => known.get(s.toLowerCase())!).join(", ") || null,
    };
    if (id) {
      const before = await db.warehouse.findUnique({ where: { id } });
      if (!before) return { error: "That warehouse no longer exists" };
      if (!isActive && before.isActive) {
        if (id === MAIN_WAREHOUSE_ID) return { error: "The main warehouse can't be switched off" };
        const left = await db.batch.aggregate({ where: { warehouseId: id, qtyOnHand: { gt: 0 } }, _sum: { qtyOnHand: true } });
        if (left._sum.qtyOnHand) return { error: `It still holds ${left._sum.qtyOnHand} units. Transfer or adjust them out before switching it off.` };
        const open = await db.stockTransfer.count({ where: { status: { in: ["DRAFT", "IN_TRANSIT"] }, OR: [{ fromId: id }, { toId: id }] } });
        if (open) return { error: `It has ${open} open transfer${open === 1 ? "" : "s"}. Receive or cancel them first.` };
      }
      await db.warehouse.update({ where: { id }, data: { ...data, isActive: id === MAIN_WAREHOUSE_ID ? true : isActive } });
      await logActivity(u.phone, "inventory", "updated warehouse", { target: `${code} · ${name}`, targetId: id, detail: !isActive && before.isActive ? "switched off" : isActive && !before.isActive ? "switched on" : undefined });
      revalidate();
      return { ok: "Saved" };
    }
    const w = await db.warehouse.create({ data: { ...data, isActive: true } });
    await logActivity(u.phone, "inventory", "added warehouse", { target: `${code} · ${name}`, targetId: w.id, detail: data.states ? `serves ${data.states}` : undefined });
    revalidate();
    return { ok: `Warehouse ${code} added` };
  } catch (e) {
    return { error: msg(e) };
  }
}

/* ---------------- Transfers ---------------- */

function linesFrom(fd: FormData): TransferLine[] {
  const out: TransferLine[] = [];
  for (const [k, v] of fd.entries()) {
    const m = k.match(/^qty_([a-z0-9]{10,40})$/i);
    const raw = String(v).trim();
    if (m && raw !== "" && raw !== "0") out.push({ batchId: m[1], qty: Number(raw) });
  }
  return out;
}

/** Saves a draft transfer from the batches and quantities picked in the sending warehouse. */
export async function createTransfer(_prev: Result | undefined, fd: FormData): Promise<Result> {
  let id = "";
  try {
    const u = await guard();
    const fromId = str(fd, "fromId", 40);
    const toId = str(fd, "toId", 40);
    const note = str(fd, "note", WH_LIMITS.note) || null;
    const lines = linesFrom(fd);
    const [from, to] = await Promise.all([db.warehouse.findUnique({ where: { id: fromId } }), db.warehouse.findUnique({ where: { id: toId } })]);
    if (!from || !to) return { error: "Choose both warehouses" };
    if (!to.isActive) return { error: `${to.code} is switched off; switch it on to send stock there` };
    const batches = await db.batch.findMany({ where: { id: { in: lines.map((l) => l.batchId) } } });
    const problems = transferProblems(fromId, toId, lines, batches);
    if (problems.length) return { error: problems.join(". ") };
    const t = await db.$transaction(async (tx) => {
      const number = await nextTransferNumber(tx);
      return tx.stockTransfer.create({
        data: { number, fromId, toId, note, createdBy: u.phone, items: { create: lines.map((l) => ({ batchId: l.batchId, qty: l.qty })) } },
      });
    });
    id = t.id;
    const units = lines.reduce((s, l) => s + l.qty, 0);
    await logActivity(u.phone, "inventory", "created stock transfer", { target: t.number, targetId: t.id, detail: `${from.code} → ${to.code} · ${units} units in ${lines.length} batch${lines.length === 1 ? "" : "es"}` });
    revalidate();
  } catch (e) {
    return { error: msg(e) };
  }
  redirect(`/admin/warehouses/transfers/${id}?created=1`);
}

/** Dispatch: the units leave the sending warehouse's batches and are in transit (not sellable). */
export async function dispatchTransfer(_prev: Result | undefined, fd: FormData): Promise<Result> {
  const id = str(fd, "id", 40);
  try {
    const u = await guard();
    const t = await db.$transaction(async (tx) => {
      const t = await tx.stockTransfer.findUnique({ where: { id }, include: { items: true, from: true, to: true } });
      if (!t) throw new UserError("That transfer no longer exists");
      if (t.status !== "DRAFT") throw new UserError(`${t.number} has already been ${t.status === "CANCELLED" ? "cancelled" : "dispatched"}`);
      if (!t.to.isActive) throw new UserError(`${t.to.code} is switched off; switch it on or cancel this transfer`);
      const batches = await tx.batch.findMany({ where: { id: { in: t.items.map((i) => i.batchId) } } });
      const problems = transferProblems(t.fromId, t.toId, t.items.map((i) => ({ batchId: i.batchId, qty: i.qty })), batches);
      if (problems.length) throw new UserError(`${problems.join(". ")}. Cancel this transfer and make a new one.`);
      for (const i of t.items) {
        // Conditional decrement: an order may have taken the units since the page loaded.
        const res = await tx.batch.updateMany({ where: { id: i.batchId, qtyOnHand: { gte: i.qty }, recalledAt: null }, data: { qtyOnHand: { decrement: i.qty } } });
        if (res.count !== 1) throw new UserError("Stock changed while dispatching. Reload and check the quantities.");
        await tx.stockMovement.create({ data: { batchId: i.batchId, qty: -i.qty, reason: "TRANSFER_OUT", actor: u.phone, note: `${t.number} to ${t.to.code}` } });
      }
      await tx.stockTransfer.update({ where: { id }, data: { status: "IN_TRANSIT", dispatchedAt: new Date(), dispatchedBy: u.phone } });
      return t;
    });
    await logActivity(u.phone, "inventory", "dispatched stock transfer", { target: t.number, targetId: id, detail: `${t.from.code} → ${t.to.code}` });
    revalidate(id);
    return { ok: `${t.number} dispatched. Its stock is off sale until ${t.to.code} receives it.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

/**
 * Receive: the units arriving are added to the same batch number in the receiving warehouse
 * (made if needed, with the same dates, cost and recall state). Short counts are recorded on the line.
 */
export async function receiveTransfer(_prev: Result | undefined, fd: FormData): Promise<Result> {
  const id = str(fd, "id", 40);
  try {
    const u = await guard();
    const { t, short } = await db.$transaction(async (tx) => {
      const t = await tx.stockTransfer.findUnique({ where: { id }, include: { items: { include: { batch: true } }, from: true, to: true } });
      if (!t) throw new UserError("That transfer no longer exists");
      if (t.status !== "IN_TRANSIT") throw new UserError(t.status === "DRAFT" ? `Dispatch ${t.number} before receiving it` : `${t.number} is already ${t.status === "RECEIVED" ? "received" : "cancelled"}`);
      let short = 0;
      const variantIds: string[] = [];
      for (const i of t.items) {
        const got = receivedQty(String(fd.get(`got_${i.id}`) ?? ""), i.qty);
        if (got === null) throw new UserError(`Batch ${i.batch.batchNo}: enter a whole number from 0 to ${i.qty}, or leave it blank for all ${i.qty}`);
        short += i.qty - got;
        let destId: string | null = null;
        if (got > 0) {
          const src = i.batch;
          const dest = (await findBatchIn(tx, src.variantId, src.batchNo, t.toId)) ?? (await tx.batch.create({
            data: {
              variantId: src.variantId, batchNo: src.batchNo, mfgDate: src.mfgDate, expiryDate: src.expiryDate, qtyReceived: 0, qtyOnHand: 0,
              costPaise: src.costPaise, warehouseId: t.toId, recalledAt: src.recalledAt, recallReason: src.recallReason,
            },
          }));
          destId = dest.id;
          // A batch recalled while in transit arrives quarantined: logged, but not put on sale.
          const quarantine = !!(src.recalledAt || dest.recalledAt);
          if (!quarantine) await tx.batch.update({ where: { id: dest.id }, data: { qtyOnHand: { increment: got }, qtyReceived: { increment: got } } });
          else await tx.batch.update({ where: { id: dest.id }, data: { qtyReceived: { increment: got }, recalledAt: dest.recalledAt ?? src.recalledAt, recallReason: dest.recallReason ?? src.recallReason } });
          await tx.stockMovement.create({ data: { batchId: dest.id, qty: quarantine ? 0 : got, reason: "TRANSFER_IN", actor: u.phone, note: `${t.number} from ${t.from.code}${quarantine ? ` · ${got} units arrived but the batch is recalled: kept in quarantine` : ""}${got < i.qty ? ` · ${i.qty - got} short` : ""}` } });
          if (!quarantine) variantIds.push(src.variantId);
        }
        await tx.stockTransferItem.update({ where: { id: i.id }, data: { qtyReceived: got, receivedBatchId: destId } });
      }
      await tx.stockTransfer.update({ where: { id }, data: { status: "RECEIVED", receivedAt: new Date(), receivedBy: u.phone } });
      return { t: { ...t, variantIds }, short };
    });
    if (t.variantIds.length) void import("@/lib/catalog/backInStock").then((m) => m.kickBackInStock([...new Set(t.variantIds)]));
    await logActivity(u.phone, "inventory", "received stock transfer", { target: t.number, targetId: id, detail: `${t.from.code} → ${t.to.code}${short ? ` · ${short} units short` : ""}` });
    revalidate(id);
    return { ok: short ? `${t.number} received with ${short} unit${short === 1 ? "" : "s"} short. Short units stay off stock; adjust if they turn up.` : `${t.number} received in ${t.to.code}.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Cancel: a draft simply closes; a transfer in transit puts its units back on the sending batches. */
export async function cancelTransfer(_prev: Result | undefined, fd: FormData): Promise<Result> {
  const id = str(fd, "id", 40);
  try {
    const u = await guard();
    const t = await db.$transaction(async (tx) => {
      const t = await tx.stockTransfer.findUnique({ where: { id }, include: { items: { include: { batch: true } }, from: true } });
      if (!t) throw new UserError("That transfer no longer exists");
      if (!["DRAFT", "IN_TRANSIT"].includes(t.status)) throw new UserError(`${t.number} is already ${t.status === "RECEIVED" ? "received" : "cancelled"}`);
      if (t.status === "IN_TRANSIT") {
        for (const i of t.items) {
          const recalled = !!i.batch.recalledAt;
          if (!recalled) await tx.batch.update({ where: { id: i.batchId }, data: { qtyOnHand: { increment: i.qty } } });
          await tx.stockMovement.create({ data: { batchId: i.batchId, qty: recalled ? 0 : i.qty, reason: "TRANSFER_IN", actor: u.phone, note: `${t.number} cancelled: back in ${t.from.code}${recalled ? ` · ${i.qty} units back but the batch is recalled: kept in quarantine` : ""}` } });
        }
      }
      await tx.stockTransfer.update({ where: { id }, data: { status: "CANCELLED" } });
      return t;
    });
    await logActivity(u.phone, "inventory", "cancelled stock transfer", { target: t.number, targetId: id, detail: t.status === "IN_TRANSIT" ? "units put back in the sending warehouse" : undefined });
    revalidate(id);
    return { ok: `${t.number} cancelled${t.status === "IN_TRANSIT" ? "; its units are back in stock where they came from" : ""}.` };
  } catch (e) {
    return { error: msg(e) };
  }
}
