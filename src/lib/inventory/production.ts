import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { planVariant, type PlanRow, type PlanSettings } from "@/lib/inventory/productionPlan";

export * from "@/lib/inventory/productionPlan";

/**
 * Production batch planning (Admin → Inventory → Production planning). Reads sales from the stock ledger
 * (SALE out, less RELEASE back from cancelled orders), stock from unrecalled, unexpired batches, and what's
 * already in open production runs; the maths is in productionPlan.ts.
 */

export const RUN_STATUSES = ["PLANNED", "IN_PRODUCTION", "DONE", "CANCELLED"] as const;
export const OPEN_RUN_STATUSES = ["PLANNED", "IN_PRODUCTION"];
export const RUN_STATUS_LABEL: Record<string, string> = { PLANNED: "Planned", IN_PRODUCTION: "In production", DONE: "Done", CANCELLED: "Cancelled" };
export const RUN_PILL: Record<string, string> = {
  PLANNED: "bg-line text-ink-soft",
  IN_PRODUCTION: "bg-grain-100 text-grain-700",
  DONE: "bg-leaf-100 text-leaf-800",
  CANCELLED: "bg-red-50 text-red-800",
};
export const RUN_LIMITS = { maxLines: 60, maxQty: 1_000_000, notesMax: 500 };
const DAY = 86_400_000;

export function planSettings(s: { productionSalesDays: number; productionLeadDays: number; productionCoverDays: number }): PlanSettings {
  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n) || lo));
  return { salesDays: clamp(s.productionSalesDays, 7, 180), leadDays: clamp(s.productionLeadDays, 0, 90), coverDays: clamp(s.productionCoverDays, 1, 365) };
}

export type PlanLine = PlanRow & {
  variantId: string; sku: string; label: string; productName: string; productId: string;
  casePack: number; shelfLifeDays: number; planned: number; sold: number;
};

export async function loadPlan(now = new Date()) {
  const settings = planSettings(await getSettings());
  const since = new Date(+now - settings.salesDays * DAY);
  const [variants, sales, open] = await Promise.all([
    db.variant.findMany({
      where: { isActive: true, product: { isActive: true } },
      select: {
        id: true, sku: true, label: true, casePack: true,
        product: { select: { id: true, name: true, shelfLifeDays: true } },
        batches: { where: { qtyOnHand: { gt: 0 }, recalledAt: null, expiryDate: { gt: now } }, select: { qtyOnHand: true, expiryDate: true } },
      },
      orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }],
    }),
    db.stockMovement.findMany({
      where: { reason: { in: ["SALE", "RELEASE"] }, createdAt: { gte: since } },
      select: { qty: true, batch: { select: { variantId: true } } },
    }),
    db.productionRunItem.findMany({ where: { run: { status: { in: OPEN_RUN_STATUSES } } }, select: { variantId: true, plannedQty: true, producedQty: true } }),
  ]);
  const sold = new Map<string, number>();
  for (const m of sales) sold.set(m.batch.variantId, (sold.get(m.batch.variantId) ?? 0) - m.qty);
  const planned = new Map<string, number>();
  for (const i of open) planned.set(i.variantId, (planned.get(i.variantId) ?? 0) + Math.max(0, i.plannedQty - i.producedQty));

  const lines: PlanLine[] = variants.map((v) => {
    const s = Math.max(0, sold.get(v.id) ?? 0);
    const p = planned.get(v.id) ?? 0;
    const row = planVariant({
      sold: s, planned: p, shelfLifeDays: v.product.shelfLifeDays, casePack: v.casePack,
      batches: v.batches.map((b) => ({ qty: b.qtyOnHand, daysLeft: (+b.expiryDate - +now) / DAY })),
    }, settings);
    return { ...row, variantId: v.id, sku: v.sku, label: v.label, productName: v.product.name, productId: v.product.id, casePack: v.casePack, shelfLifeDays: v.product.shelfLifeDays, planned: p, sold: s };
  });
  return { settings, lines };
}

/** PR-0001, PR-0002, … (a counter in Settings, like purchase orders). */
export async function nextRunNumber(tx: Prisma.TransactionClient) {
  const row = await tx.setting.findUnique({ where: { key: "productionSeq" } });
  const n = (row ? Number(row.value) : 0) + 1;
  await tx.setting.upsert({ where: { key: "productionSeq" }, update: { value: String(n) }, create: { key: "productionSeq", value: String(n) } });
  return `PR-${String(n).padStart(4, "0")}`;
}
