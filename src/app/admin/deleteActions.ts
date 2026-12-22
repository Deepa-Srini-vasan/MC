"use server";

/*
 * Delete buttons for admin records that only had add / edit / switch off.
 * Each one deletes only a record nothing else depends on. When orders, stock, payments or
 * vouchers still point at it, it refuses and says what to do instead (usually switch it off),
 * so no history, stock or accounts figure is lost.
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { MAIN_WAREHOUSE_ID } from "@/lib/inventory/warehouseRules";
import type { ActionResult } from "./(panel)/products/ActionForm";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function staff(area: string) {
  const u = await requireStaff(area);
  if (!u) throw new UserError("You don't have access to this.");
  if (u.mustChangePassword) throw new UserError("Set your own password first.");
  return u;
}

class UserError extends Error {}
const fail = (e: unknown): ActionResult => {
  if (e instanceof UserError) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong. Please try again." };
};
const id = (fd: FormData) => String(fd.get("id") ?? "");

export async function deleteSupplier(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("inventory");
    const s = await db.supplier.findUnique({ where: { id: id(fd) }, include: { _count: { select: { purchaseOrders: true, payments: true } } } });
    if (!s) return { error: "This supplier no longer exists" };
    const { purchaseOrders: pos, payments } = s._count;
    if (pos || payments) {
      return { error: `${s.name} has ${[pos && plural(pos, "purchase order"), payments && plural(payments, "payment")].filter(Boolean).join(" and ")}, so it can't be deleted (your purchase records need it). Switch it off instead.` };
    }
    await db.supplier.delete({ where: { id: s.id } });
    await logActivity(u.phone, "inventory", "deleted supplier", { target: s.name, targetId: s.id });
    revalidatePath("/admin/suppliers");
  } catch (e) {
    return fail(e);
  }
  redirect("/admin/suppliers?deleted=1");
}

export async function deletePackagingMaterial(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("inventory");
    const m = await db.packagingMaterial.findUnique({ where: { id: id(fd) }, include: { _count: { select: { movements: true } } } });
    if (!m) return { error: "This material no longer exists" };
    if (m._count.movements) {
      return { error: `${m.name} has stock history (${plural(m._count.movements, "entry", "entries")}), so it can't be deleted. Switch it off instead.` };
    }
    await db.packagingMaterial.delete({ where: { id: m.id } }); // its per-product settings go with it
    await logActivity(u.phone, "inventory", "deleted packaging material", { target: m.name, targetId: m.id });
    revalidatePath("/admin/packaging");
  } catch (e) {
    return fail(e);
  }
  redirect("/admin/packaging?deleted=1");
}

export async function deleteWarehouse(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("inventory");
    const w = await db.warehouse.findUnique({ where: { id: id(fd) }, include: { _count: { select: { batches: true, transfersIn: true, transfersOut: true } } } });
    if (!w) return { error: "This warehouse no longer exists" };
    if (w.id === MAIN_WAREHOUSE_ID) return { error: "The main warehouse can't be deleted." };
    const transfers = w._count.transfersIn + w._count.transfersOut;
    if (w._count.batches || transfers) {
      return { error: `${w.code} has ${[w._count.batches && plural(w._count.batches, "stock batch", "stock batches"), transfers && plural(transfers, "transfer")].filter(Boolean).join(" and ")}, so it can't be deleted. Switch it off instead.` };
    }
    await db.warehouse.delete({ where: { id: w.id } });
    await logActivity(u.phone, "inventory", "deleted warehouse", { target: `${w.code} · ${w.name}`, targetId: w.id });
    revalidatePath("/admin/warehouses");
    return { ok: true, message: `Deleted ${w.code}.`, at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteLedgerAccount(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("books");
    if (u.role !== "ADMIN") return { error: "Only an admin can delete an account." };
    const a = await db.ledgerAccount.findUnique({ where: { id: id(fd) }, include: { _count: { select: { lines: true, statementLines: true } } } });
    if (!a) return { error: "This account no longer exists" };
    if (a.systemKey) return { error: `${a.name} is used by the store's automatic entries, so it can't be deleted.` };
    if (a._count.lines || a._count.statementLines) {
      return { error: `${a.name} has entries (${plural(a._count.lines + a._count.statementLines, "line")}), so it can't be deleted. Switch it off instead.` };
    }
    if (a.openingPaise) return { error: `${a.name} has an opening balance. Set it to 0 first, then delete.` };
    await db.ledgerAccount.delete({ where: { id: a.id } });
    await logActivity(u.phone, "books", "deleted account", { target: `${a.code} ${a.name}`, targetId: a.id });
    revalidatePath("/admin/books/accounts");
    return { ok: true, message: `Deleted ${a.name}.`, at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteAffiliate(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("customers");
    const a = await db.affiliate.findUnique({ where: { id: id(fd) }, include: { coupon: true, _count: { select: { commissions: true, payouts: true } } } });
    if (!a) return { error: "This affiliate no longer exists" };
    if (a._count.commissions || a._count.payouts) {
      return { error: `${a.name} has ${[a._count.commissions && plural(a._count.commissions, "commission"), a._count.payouts && plural(a._count.payouts, "payout")].filter(Boolean).join(" and ")}, so they can't be deleted. Switch them off instead.` };
    }
    await db.$transaction(async (tx) => {
      await tx.affiliate.delete({ where: { id: a.id } });
      // Their code goes too if no order used it; a used code is kept (switched off) because orders refer to it.
      if (a.coupon.usedCount === 0) await tx.coupon.delete({ where: { id: a.couponId } });
      else await tx.coupon.update({ where: { id: a.couponId }, data: { isActive: false } });
    });
    await logActivity(u.phone, "customers", "deleted affiliate", { target: a.name, targetId: a.id, detail: a.coupon.code });
    revalidatePath("/admin/affiliates");
    revalidatePath("/admin/coupons");
  } catch (e) {
    return fail(e);
  }
  redirect("/admin/affiliates?deleted=1");
}

export async function deleteBusinessAccount(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("b2b");
    const b = await db.businessAccount.findUnique({ where: { id: id(fd) }, include: { _count: { select: { orders: true, quotes: true, payments: true } } } });
    if (!b) return { error: "This business account no longer exists" };
    const { orders, quotes, payments } = b._count;
    if (orders || quotes || payments) {
      return { error: `${b.businessName} has ${[orders && plural(orders, "order"), quotes && plural(quotes, "quote"), payments && plural(payments, "payment")].filter(Boolean).join(", ")}, so it can't be deleted (invoices and the statement need it). Suspend it instead.` };
    }
    await db.businessAccount.delete({ where: { id: b.id } }); // team members and delivery sites go with it; the person's login stays as a normal customer
    await logActivity(u.phone, "b2b", "deleted business account", { target: b.businessName, targetId: b.id, detail: b.gstin });
    revalidatePath("/admin/b2b");
  } catch (e) {
    return fail(e);
  }
  redirect("/admin/b2b?deleted=1");
}

export async function deleteLead(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("b2b");
    const l = await db.lead.findUnique({ where: { id: id(fd) } });
    if (!l) return { error: "This enquiry no longer exists" };
    await db.lead.delete({ where: { id: l.id } });
    await logActivity(u.phone, "b2b", "deleted enquiry", { target: l.company, targetId: l.id, detail: l.name });
    revalidatePath("/admin/b2b/leads");
    return { ok: true, message: "Deleted.", at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteProductionRun(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("inventory");
    const r = await db.productionRun.findUnique({ where: { id: id(fd) }, include: { items: { select: { _count: { select: { batches: true } } } } } });
    if (!r) return { error: "This production run no longer exists" };
    if (r.items.some((i) => i._count.batches > 0)) return { error: `${r.number} has stock received from it, so it can't be deleted.` };
    if (r.status !== "PLANNED" && r.status !== "CANCELLED") return { error: `${r.number} is already in production. Cancel it first, then delete.` };
    await db.productionRun.delete({ where: { id: r.id } }); // its planned lines go with it
    await logActivity(u.phone, "inventory", "deleted production run", { target: r.number, targetId: r.id });
    revalidatePath("/admin/production");
  } catch (e) {
    return fail(e);
  }
  redirect("/admin/production?deleted=1");
}

/** A draft purchase order (same rule as the Delete on its own page), from the purchase-order list. */
export async function deletePurchaseOrder(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("inventory");
    const po = await db.purchaseOrder.findUnique({ where: { id: id(fd) }, select: { id: true, status: true, number: true, supplierId: true, _count: { select: { payments: true } } } });
    if (!po) return { ok: true, message: "Already deleted.", at: Date.now() };
    if (po.status !== "DRAFT") throw new UserError(`${po.number} has been sent, so it can't be deleted. Cancel it from its page instead.`);
    if (po._count.payments) throw new UserError(`${po.number} has ${plural(po._count.payments, "payment")} recorded; remove them first.`);
    await db.purchaseOrder.delete({ where: { id: po.id } });
    await logActivity(u.phone, "purchasing", "deleted draft purchase order", { target: po.number, targetId: po.id });
    revalidatePath("/admin/purchase-orders");
    revalidatePath("/admin/suppliers");
    revalidatePath(`/admin/suppliers/${po.supplierId}`);
    return { ok: true, message: `Deleted ${po.number}.`, at: Date.now() };
  } catch (e) {
    return fail(e);
  }
}
