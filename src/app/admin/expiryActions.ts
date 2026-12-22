"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { getSettings } from "@/lib/core/settings";
import { CLEARANCE_PREFIX, clearanceEnds } from "@/lib/catalog/expiryRules";

export type ClearanceResult = { ok?: string; error?: string } | null;

/**
 * Near-expiry clearance (QA-096): a % off offer on one pack size that ends before the batch expires.
 * Orders take the batch that expires first, so clearance buyers get the near-expiry units; the label tells
 * them the best-before date.
 */
export async function startClearance(_prev: ClearanceResult, fd: FormData): Promise<ClearanceResult> {
  const u = (await requireStaff("inventory")) && (await requireStaff("coupons"));
  if (!u) return { error: "Clearance offers need Inventory and Offers access. Ask an admin." };
  const batch = await db.batch.findUnique({ where: { id: String(fd.get("batchId") ?? "") }, include: { variant: { include: { product: { select: { name: true } } } } } });
  if (!batch || batch.qtyOnHand <= 0 || batch.recalledAt) return { error: "That batch has no stock to clear." };
  const pct = Number(fd.get("pct"));
  if (!Number.isInteger(pct) || pct < 5 || pct > 70) return { error: "Discount must be a whole number from 5 to 70%." };
  const { minShelfLifeDays } = await getSettings();
  const endsAt = clearanceEnds(batch.expiryDate, minShelfLifeDays);
  if (!endsAt) return { error: "This batch is too close to expiry to sell. Write it off from Inventory instead." };
  const active = await db.offer.findFirst({ where: { isActive: true, appliesTo: "VARIANT", targetIds: batch.variantId, name: { startsWith: CLEARANCE_PREFIX }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] } });
  if (active) return { error: `“${active.label}” is already running for this pack. Change or stop it in Offers.` };
  const best = batch.expiryDate.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const o = await db.offer.create({
    data: {
      name: `${CLEARANCE_PREFIX}${batch.variant.product.name} ${batch.variant.label} · batch ${batch.batchNo}`.slice(0, 80),
      label: `${pct}% off ${batch.variant.product.name} ${batch.variant.label}: best before ${best}`.slice(0, 120),
      type: "PRODUCT_PERCENT", value: pct, appliesTo: "VARIANT", targetIds: batch.variantId,
      maxUnits: batch.qtyOnHand, startsAt: new Date(), endsAt, isActive: true, showCountdown: false, stackWithCoupon: false,
    },
  });
  await logActivity(u.phone, "inventory", "started a near-expiry clearance offer", { target: o.label, targetId: o.id, detail: `${batch.qtyOnHand} units, ends ${endsAt.toISOString().slice(0, 10)}` });
  revalidatePath("/admin/inventory/expiry");
  revalidatePath("/admin/offers");
  revalidatePath("/p/[slug]", "page");
  revalidatePath("/c/[slug]", "page");
  return { ok: `Clearance live: ${o.label}. It ends ${endsAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}.` };
}
