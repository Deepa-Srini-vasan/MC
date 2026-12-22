"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { refreshAllTiers, refreshTierAndNotify, TIER_LABEL } from "@/lib/marketing/loyaltyTiers";

type Result = { error?: string; ok?: string };

async function guard() {
  const u = await requireStaff("customers");
  if (!u) throw new Error("You don't have access to customers");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

/** Recalculates one customer's tier from their last 12 months of delivered orders. */
export async function recalculateTier(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = String(fd.get("id") ?? "");
    const c = id ? await db.user.findUnique({ where: { id }, select: { role: true, phone: true, name: true, deletedAt: true } }) : null;
    if (!c || c.role !== "CUSTOMER") return { error: "Customer not found" };
    if (c.deletedAt) return { error: "This customer deleted their account" };
    const r = await refreshTierAndNotify(id);
    if (!r) return { error: "Couldn't recalculate the tier. Please try again." };
    revalidatePath(`/admin/customers/${id}`);
    revalidatePath("/admin/customers");
    revalidatePath("/admin/loyalty");
    if (r.before === r.after) return { ok: `No change: still ${TIER_LABEL[r.after]}.` };
    await logActivity(u.phone, "customers", "recalculated loyalty tier", { target: c.name ? `${c.name} (${c.phone})` : c.phone, targetId: id, detail: `${TIER_LABEL[r.before]} → ${TIER_LABEL[r.after]}` });
    return { ok: `Updated: ${TIER_LABEL[r.before]} → ${TIER_LABEL[r.after]}.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong" };
  }
}

/** Recalculates every recent customer now (the same as the nightly job). */
export async function recalculateAllTiers(_prev: Result | undefined, _fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const r = await refreshAllTiers();
    await logActivity(u.phone, "customers", "recalculated all loyalty tiers", { detail: `${r.checked} checked · ${r.up} up · ${r.down} down` });
    revalidatePath("/admin/loyalty");
    revalidatePath("/admin/customers");
    return { ok: `Checked ${r.checked} customer${r.checked === 1 ? "" : "s"}: ${r.up} moved up, ${r.down} moved down.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong" };
  }
}
