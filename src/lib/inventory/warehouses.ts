import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { MAIN_WAREHOUSE_ID, nextTransferSeq, transferNumber, warehouseRank } from "@/lib/inventory/warehouseRules";

type Tx = Prisma.TransactionClient | typeof db;

/** The main warehouse always exists: every batch made before warehouses were added sits in it. */
export async function ensureMainWarehouse(tx: Tx = db) {
  await tx.warehouse.upsert({ where: { id: MAIN_WAREHOUSE_ID }, update: {}, create: { id: MAIN_WAREHOUSE_ID, code: "MAIN", name: "Main warehouse", sortOrder: 0 } });
}

export async function listWarehouses(opts: { activeOnly?: boolean } = {}) {
  await ensureMainWarehouse();
  return db.warehouse.findMany({ where: opts.activeOnly ? { isActive: true } : {}, orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { code: "asc" }] });
}

/** Picking order of warehouses for an order to this state (see warehouseRank). */
export async function warehouseRankFor(tx: Tx, state: string | null | undefined) {
  const ws = await tx.warehouse.findMany({ select: { id: true, code: true, states: true, sortOrder: true, isActive: true } });
  return warehouseRank(ws, state);
}

/** Sellable units per warehouse per variant (not expired, not recalled). */
export async function stockByWarehouse(now = new Date()) {
  const rows = await db.batch.groupBy({
    by: ["variantId", "warehouseId"],
    where: { qtyOnHand: { gt: 0 }, recalledAt: null, expiryDate: { gt: now } },
    _sum: { qtyOnHand: true },
  });
  const out = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const m = out.get(r.variantId) ?? new Map<string, number>();
    m.set(r.warehouseId, r._sum.qtyOnHand ?? 0);
    out.set(r.variantId, m);
  }
  return out;
}

export async function nextTransferNumber(tx: Tx) {
  const last = await tx.stockTransfer.findFirst({ orderBy: { createdAt: "desc" }, select: { number: true } });
  let n = nextTransferSeq(last?.number);
  while (await tx.stockTransfer.findUnique({ where: { number: transferNumber(n) }, select: { id: true } })) n++;
  return transferNumber(n);
}

/** Batch with this number for this pack in this warehouse, if any (batch numbers repeat across warehouses). */
export function findBatchIn(tx: Tx, variantId: string, batchNo: string, warehouseId: string) {
  return tx.batch.findFirst({ where: { variantId, batchNo, warehouseId } });
}

/** Warehouse codes and units an order's stock was taken from. */
export async function orderShipsFrom(orderId: string) {
  const rows = await db.batchAllocation.findMany({
    where: { orderItem: { orderId } },
    select: { qty: true, batch: { select: { warehouse: { select: { code: true, name: true } } } } },
  });
  return rows.map((r) => ({ code: r.batch.warehouse.code, name: r.batch.warehouse.name, qty: r.qty }));
}

/** The warehouse a receive form chose (field "warehouseId"); the main warehouse when none was chosen. Throws for an unknown or inactive one. */
export async function chosenWarehouse(fd: FormData, tx: Tx = db): Promise<string> {
  const id = String(fd.get("warehouseId") ?? "").trim() || MAIN_WAREHOUSE_ID;
  if (id === MAIN_WAREHOUSE_ID) { await ensureMainWarehouse(tx); return id; }
  const w = await tx.warehouse.findUnique({ where: { id }, select: { isActive: true } });
  if (!w || !w.isActive) throw new Error("Choose an active warehouse to receive the stock into");
  return id;
}
