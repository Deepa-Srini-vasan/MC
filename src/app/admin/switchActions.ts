"use server";

/*
 * Switch off / Switch on buttons for admin list rows. Each one follows the same rules as the
 * switch on the record's own page (and reuses that action where one exists), returning a short
 * message for the row instead of throwing.
 */

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { canSend } from "@/lib/marketing/campaigns";
import { canDecideB2B } from "@/lib/orders/refundLimits";
import { MAIN_WAREHOUSE_ID } from "@/lib/inventory/warehouseRules";
import { landingPath } from "@/lib/marketing/landingPageRules";
import type { ActionResult } from "./(panel)/products/ActionForm";
import { setSupplierActive } from "./purchasingActions";
import { setStaffActive } from "./staffActions";
import { reviewBusiness } from "./actions";
import { setCustomerBlocked } from "./customerActions";

class UserError extends Error {}
const ok = (message: string): ActionResult => ({ ok: true, message, at: Date.now() });
const id = (fd: FormData) => String(fd.get("id") ?? "");

/** A plain Error thrown by our own rules carries a message meant for staff; anything else does not. */
function fail(e: unknown): ActionResult {
  if (e instanceof UserError || (e instanceof Error && e.constructor === Error && !("code" in e) && e.message.length < 200)) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong. Please try again." };
}

async function staff(area: string) {
  const u = await requireStaff(area);
  if (!u) throw new UserError("You don't have access to this.");
  if (u.mustChangePassword) throw new UserError("Set your own password first.");
  return u;
}

/** Wraps an existing on/off action that takes `id` + `active` and throws on a refusal. */
async function flip(action: (fd: FormData) => Promise<void>, recordId: string, active: boolean, message: string): Promise<ActionResult> {
  try {
    const fd = new FormData();
    fd.set("id", recordId);
    fd.set("active", active ? "1" : "0");
    await action(fd);
    return ok(message);
  } catch (e) {
    return fail(e);
  }
}

export async function switchSupplier(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await db.supplier.findUnique({ where: { id: id(fd) }, select: { id: true, name: true, isActive: true } });
  if (!s) return { error: "This supplier no longer exists." };
  return flip(setSupplierActive, s.id, !s.isActive, s.isActive ? `${s.name} is switched off; it won't show when making purchase orders.` : `${s.name} is switched on.`);
}

export async function switchStaff(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  const u = await db.user.findUnique({ where: { id: id(fd) }, select: { id: true, name: true, phone: true, staffActive: true } });
  if (!u) return { error: "This staff member no longer exists." };
  const who = u.name ?? u.phone;
  return flip(setStaffActive, u.id, !u.staffActive, u.staffActive ? `${who} is switched off and signed out everywhere.` : `${who} can sign in again.`);
}

export async function switchBusinessAccount(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("b2b");
    if (!canDecideB2B(u.role)) throw new UserError("Business accounts are suspended by sales or a manager.");
    const b = await db.businessAccount.findUnique({ where: { id: id(fd) }, select: { id: true, businessName: true, status: true } });
    if (!b) return { error: "This business account no longer exists." };
    if (b.status !== "APPROVED" && b.status !== "SUSPENDED") throw new UserError("Approve or reject this account from its page first.");
    const f = new FormData();
    f.set("id", b.id);
    f.set("decision", b.status === "APPROVED" ? "suspend" : "reactivate");
    await reviewBusiness(f);
    return ok(b.status === "APPROVED" ? `${b.businessName} is suspended; it can't order at business prices.` : `${b.businessName} is active again.`);
  } catch (e) {
    return fail(e);
  }
}

export async function switchAffiliate(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("customers");
    if (!canSend(u.role)) throw new UserError("Only admins and managers can change affiliates.");
    const a = await db.affiliate.findUnique({ where: { id: id(fd) }, select: { id: true, name: true, isActive: true, couponId: true } });
    if (!a) return { error: "This partner no longer exists." };
    const isActive = !a.isActive;
    // The partner's code works only while the partner is on (same as the edit form).
    await db.$transaction([
      db.affiliate.update({ where: { id: a.id }, data: { isActive } }),
      db.coupon.update({ where: { id: a.couponId }, data: { isActive } }),
    ]);
    await logActivity(u.phone, "customers", isActive ? "turned on affiliate" : "turned off affiliate", { target: a.name, targetId: a.id });
    revalidatePath("/admin/affiliates");
    revalidatePath(`/admin/affiliates/${a.id}`);
    revalidatePath("/admin/coupons");
    return ok(isActive ? `${a.name} is on; their code works again.` : `${a.name} is off; their code stops working.`);
  } catch (e) {
    return fail(e);
  }
}

export async function switchPackaging(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("inventory");
    const m = await db.packagingMaterial.findUnique({ where: { id: id(fd) }, select: { id: true, name: true, isActive: true } });
    if (!m) return { error: "This material no longer exists." };
    await db.packagingMaterial.update({ where: { id: m.id }, data: { isActive: !m.isActive } });
    await logActivity(u.phone, "inventory", m.isActive ? "switched off packaging material" : "switched on packaging material", { target: m.name, targetId: m.id });
    revalidatePath("/admin/packaging");
    revalidatePath(`/admin/packaging/${m.id}`);
    return ok(m.isActive ? `${m.name} is switched off.` : `${m.name} is switched on.`);
  } catch (e) {
    return fail(e);
  }
}

export async function switchWarehouse(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("inventory");
    const w = await db.warehouse.findUnique({ where: { id: id(fd) }, select: { id: true, code: true, name: true, isActive: true } });
    if (!w) return { error: "That warehouse no longer exists." };
    if (w.isActive) {
      // Same checks as the warehouse edit form.
      if (w.id === MAIN_WAREHOUSE_ID) throw new UserError("The main warehouse can't be switched off.");
      const left = await db.batch.aggregate({ where: { warehouseId: w.id, qtyOnHand: { gt: 0 } }, _sum: { qtyOnHand: true } });
      if (left._sum.qtyOnHand) throw new UserError(`It still holds ${left._sum.qtyOnHand} units. Transfer or adjust them out before switching it off.`);
      const open = await db.stockTransfer.count({ where: { status: { in: ["DRAFT", "IN_TRANSIT"] }, OR: [{ fromId: w.id }, { toId: w.id }] } });
      if (open) throw new UserError(`It has ${open} open transfer${open === 1 ? "" : "s"}. Receive or cancel them first.`);
    }
    await db.warehouse.update({ where: { id: w.id }, data: { isActive: !w.isActive } });
    await logActivity(u.phone, "inventory", "updated warehouse", { target: `${w.code} · ${w.name}`, targetId: w.id, detail: w.isActive ? "switched off" : "switched on" });
    revalidatePath("/admin/warehouses");
    return ok(w.isActive ? `${w.code} is switched off.` : `${w.code} is switched on.`);
  } catch (e) {
    return fail(e);
  }
}

export async function switchLandingPage(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  try {
    const u = await staff("settings");
    const p = await db.landingPage.findUnique({ where: { id: id(fd) }, select: { id: true, title: true, slug: true, isActive: true, _count: { select: { sections: { where: { isActive: true } } } } } });
    if (!p) return { error: "This page no longer exists." };
    if (!p.isActive && !p._count.sections) throw new UserError("Turn on at least one section before publishing the page.");
    await db.landingPage.update({ where: { id: p.id }, data: { isActive: !p.isActive } });
    await logActivity(u.phone, "content", p.isActive ? "unpublished landing page" : "published landing page", { target: p.title, targetId: p.id });
    revalidatePath("/admin/landing-pages");
    revalidatePath(`/admin/landing-pages/${p.id}`);
    revalidatePath(landingPath(p.slug));
    revalidatePath("/sitemap.xml");
    return ok(p.isActive ? `${p.title} is unpublished.` : `${p.title} is live.`);
  } catch (e) {
    return fail(e);
  }
}

/** Unblock from the customer list (blocking needs a reason, so it stays on the customer's page). */
export async function unblockCustomer(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  const f = new FormData();
  f.set("id", id(fd));
  const r = await setCustomerBlocked(undefined, f);
  return r?.error ? { error: r.error } : ok("Customer unblocked. They can log in and order again.");
}
