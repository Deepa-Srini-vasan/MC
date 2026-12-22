"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";

type Result = { error?: string; ok?: string } | undefined;

/** COD on/off is a customers decision, also open to order staff (who see the refusals). */
async function guard() {
  const u = (await requireStaff("customers")) ?? (await requireStaff("orders"));
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

/** Turns cash on delivery off (with a reason) or back on for one customer. */
export async function setCustomerCod(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard();
    const id = String(fd.get("id") ?? "");
    const enable = fd.get("enable") === "1";
    const reason = String(fd.get("reason") ?? "").trim().slice(0, 300);
    const c = id ? await db.user.findUnique({ where: { id } }) : null;
    if (!c || c.role !== "CUSTOMER") return { error: "Customer not found" };
    if (c.deletedAt) return { error: "This customer deleted their account" };
    if (!enable && reason.length < 5) return { error: "Give a reason of at least 5 characters (staff only, never shown to the customer)" };
    if (enable === !c.codDisabled) return { ok: enable ? "COD is already on" : "COD is already off" };
    await db.user.update({ where: { id }, data: enable ? { codDisabled: false, codDisabledReason: null } : { codDisabled: true, codDisabledReason: reason } });
    await logActivity(staff.phone, "customers", enable ? "turned COD back on" : "turned COD off", {
      target: c.name ? `${c.name} (${c.phone})` : c.phone,
      targetId: c.id,
      detail: enable ? (c.codDisabledReason ? `was off: ${c.codDisabledReason}` : undefined) : reason,
    });
    revalidatePath(`/admin/customers/${id}`);
    revalidatePath("/admin/cod-risk");
    return { ok: enable ? "Cash on delivery is on again for this customer" : "Cash on delivery is now off for this customer" };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not save" };
  }
}
