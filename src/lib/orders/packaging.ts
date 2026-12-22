import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { packagingNeeded, usageNote } from "@/lib/orders/packagingRules";

type Tx = Prisma.TransactionClient;

/**
 * Takes an order's packaging off stock when it is packed (called inside changeOrderStatus).
 * Once per order: an order put back to packed (e.g. a cancelled shipment) uses nothing more.
 * Never blocks packing: stock can go below zero, which the Packaging page shows as "short".
 */
export async function usePackagingForOrder(tx: Tx, orderId: string, actor: string): Promise<string | null> {
  if (await tx.packagingMovement.findFirst({ where: { orderId, reason: "USE" }, select: { id: true } })) return null;
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { variantId: true, qty: true } });
  if (!items.length) return null;
  const [materials, uses] = await Promise.all([
    tx.packagingMaterial.findMany({ select: { id: true, name: true, unit: true, perOrder: true, isActive: true } }),
    tx.packagingUse.findMany({ where: { variantId: { in: items.map((i) => i.variantId) } } }),
  ]);
  if (!materials.length) return null;
  const need = packagingNeeded(items, uses, materials);
  const used: { name: string; unit: string; qty: number }[] = [];
  for (const [materialId, qty] of need) {
    await tx.packagingMaterial.update({ where: { id: materialId }, data: { onHand: { decrement: qty } } });
    await tx.packagingMovement.create({ data: { materialId, qty: -qty, reason: "USE", orderId, actor } });
    const m = materials.find((x) => x.id === materialId)!;
    used.push({ name: m.name, unit: m.unit, qty });
  }
  return used.length ? usageNote(used) : null;
}

/** Active materials at or below their alert level (for the stock alert and the dashboard). */
export async function lowPackaging() {
  const rows = await db.packagingMaterial.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  return rows.filter((m) => m.onHand <= m.reorderAt).map((m) => ({ id: m.id, name: m.name, unit: m.unit, onHand: m.onHand, reorderAt: m.reorderAt }));
}

/** Units of each material used in the last `days` days. */
export async function usedSince(days = 30) {
  const rows = await db.packagingMovement.groupBy({ by: ["materialId"], where: { reason: "USE", createdAt: { gte: new Date(Date.now() - days * 86_400_000) } }, _sum: { qty: true } });
  return new Map(rows.map((r) => [r.materialId, -(r._sum.qty ?? 0)]));
}
