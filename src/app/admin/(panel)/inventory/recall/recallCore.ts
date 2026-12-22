import { db } from "@/lib/core/db";
import { allocateFefo } from "@/lib/orders/orders";
import { notify } from "@/lib/messaging/notify";
import { NOT_SHIPPED_STATUSES } from "../ledger";

/**
 * Batch recall logic, kept apart from the server actions so it can be checked from scripts.
 * Callers are responsible for staff access checks.
 */

/** Orders where the customer has (or soon will have) the product in hand. */
export const RECEIVED_STATUSES = ["SHIPPED", "DELIVERED", "RETURN_REQUESTED", "REFUNDED", "RTO"];
/** Of those, who should get a "do not eat" notice (RTO parcels came back to us). */
const NOTICE_STATUSES = ["SHIPPED", "DELIVERED", "RETURN_REQUESTED", "REFUNDED"];

export const DEFAULT_RECALL_MESSAGE =
  "Important safety notice from Nutri Foodzee: {product} ({pack}) from batch {batch}, sent in your order {order}, is being recalled. " +
  "Please do not eat it. Reply to this message and we will arrange a free replacement or a full refund. We're sorry for the trouble.";

export type AffectedOrder = {
  orderId: string;
  number: string;
  status: string;
  name: string;
  phone: string;
  city: string;
  qty: number;
  orderedAt: Date;
  shippedAt: Date | null;
  deliveredAt: Date | null;
  awb: string | null;
  allocationIds: string[];
};

export async function recallImpact(batchId: string) {
  const batch = await db.batch.findUnique({
    where: { id: batchId },
    include: {
      variant: { include: { product: { select: { name: true } } } },
      allocations: { include: { orderItem: { include: { order: true } } } },
    },
  });
  if (!batch) return null;
  // The same batch number can sit in several warehouses: a recall covers every copy.
  const copies = await db.batch.findMany({
    where: { variantId: batch.variantId, batchNo: batch.batchNo },
    select: { id: true, qtyOnHand: true, recalledAt: true, warehouse: { select: { code: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
  const allocations = await db.batchAllocation.findMany({
    where: { batchId: { in: copies.map((c) => c.id) } },
    include: { orderItem: { include: { order: true } } },
  });
  const byOrder = new Map<string, AffectedOrder>();
  for (const a of allocations) {
    const o = a.orderItem.order;
    const row = byOrder.get(o.id) ?? {
      orderId: o.id, number: o.number, status: o.status, name: o.shipName, phone: o.shipPhone, city: o.shipCity, qty: 0,
      orderedAt: o.createdAt, shippedAt: o.shippedAt, deliveredAt: o.deliveredAt, awb: o.awb, allocationIds: [],
    };
    row.qty += a.qty;
    row.allocationIds.push(a.id);
    byOrder.set(o.id, row);
  }
  const orders = [...byOrder.values()].sort((a, b) => +b.orderedAt - +a.orderedAt);
  const replacementStock = await db.batch.aggregate({
    where: { variantId: batch.variantId, batchNo: { not: batch.batchNo }, recalledAt: null, expiryDate: { gt: new Date() } },
    _sum: { qtyOnHand: true },
  });
  return {
    batch,
    copies,
    notShipped: orders.filter((o) => NOT_SHIPPED_STATUSES.includes(o.status)),
    received: orders.filter((o) => RECEIVED_STATUSES.includes(o.status)),
    other: orders.filter((o) => !NOT_SHIPPED_STATUSES.includes(o.status) && !RECEIVED_STATUSES.includes(o.status)),
    replacementStock: replacementStock._sum.qtyOnHand ?? 0,
  };
}

export type RecallSummary = { batchNo: string; quarantined: number; swapped: string[]; flagged: string[]; received: number };

/**
 * Recalls a batch: stops it being sold, quarantines what is on the shelf, moves unshipped orders to
 * other good batches (earliest expiry first) or flags them when there is no replacement stock.
 */
export async function executeRecall(batchId: string, reason: string, actor: string): Promise<RecallSummary> {
  return db.$transaction(async (tx) => {
    const batch = await tx.batch.findUnique({ where: { id: batchId } });
    if (!batch) throw new Error("That batch no longer exists");
    if (batch.recalledAt) throw new Error(`Batch ${batch.batchNo} is already recalled`);
    // Every warehouse's copy of this batch number. Mark them first so the re-allocation below can never pick them.
    const ids = (await tx.batch.findMany({ where: { variantId: batch.variantId, batchNo: batch.batchNo, recalledAt: null }, select: { id: true } })).map((x) => x.id);
    await tx.batch.updateMany({ where: { id: { in: ids } }, data: { recalledAt: new Date(), recallReason: reason } });

    const allocs = await tx.batchAllocation.findMany({
      where: { batchId: { in: ids }, orderItem: { order: { status: { in: NOT_SHIPPED_STATUSES } } } },
      include: { orderItem: { include: { order: { select: { id: true, number: true, status: true } } } } },
    });
    const swapped = new Set<string>();
    const flagged = new Set<string>();
    const notes = new Map<string, { status: string; parts: string[] }>();
    const addNote = (o: { id: string; status: string }, text: string) => {
      const n = notes.get(o.id) ?? { status: o.status, parts: [] };
      n.parts.push(text);
      notes.set(o.id, n);
    };

    for (const a of allocs) {
      const order = a.orderItem.order;
      const avail = await tx.batch.aggregate({
        where: { variantId: batch.variantId, id: { notIn: ids }, recalledAt: null, expiryDate: { gt: new Date() } },
        _sum: { qtyOnHand: true },
      });
      if ((avail._sum.qtyOnHand ?? 0) < a.qty) {
        flagged.add(order.number);
        addNote(order, `Recalled batch — no replacement stock (${a.orderItem.productName} ${a.orderItem.variantLabel} × ${a.qty}, batch ${batch.batchNo}). Hold this order until stock arrives or cancel it.`);
        continue;
      }
      // Put the units back on the recalled batch (they are quarantined below) and take fresh ones.
      await tx.batchAllocation.delete({ where: { id: a.id } });
      await tx.batch.update({ where: { id: a.batchId }, data: { qtyOnHand: { increment: a.qty } } });
      await tx.stockMovement.create({ data: { batchId: a.batchId, qty: a.qty, reason: "RELEASE", orderId: order.id, actor, note: "Taken off order: batch recalled" } });
      const before = new Set((await tx.batchAllocation.findMany({ where: { orderItemId: a.orderItemId }, select: { id: true } })).map((x) => x.id));
      await allocateFefo(tx, a.orderItemId, batch.variantId, a.qty, actor);
      const fresh = await tx.batchAllocation.findMany({ where: { orderItemId: a.orderItemId }, include: { batch: { select: { batchNo: true } } } });
      const newBatches = fresh.filter((x) => !before.has(x.id)).map((x) => `${x.batch.batchNo} × ${x.qty}`).join(", ");
      swapped.add(order.number);
      addNote(order, `Batch ${batch.batchNo} recalled — ${a.orderItem.productName} ${a.orderItem.variantLabel} re-allocated to batch ${newBatches}.${order.status === "PACKED" ? " Repack this order with the new batch." : ""}`);
    }
    for (const [orderId, n] of notes) {
      await tx.orderEvent.create({ data: { orderId, status: n.status, actor, note: n.parts.join(" ") } });
    }

    let quarantined = 0;
    for (const id of ids) {
      const now = await tx.batch.findUniqueOrThrow({ where: { id } });
      if (now.qtyOnHand > 0) {
        await tx.stockMovement.create({ data: { batchId: id, qty: -now.qtyOnHand, reason: "RECALL", actor, note: `Quarantined: ${reason}`.slice(0, 300) } });
        await tx.batch.update({ where: { id }, data: { qtyOnHand: 0 } });
        quarantined += now.qtyOnHand;
      }
    }
    const received = await tx.batchAllocation.count({ where: { batchId: { in: ids }, orderItem: { order: { status: { in: RECEIVED_STATUSES } } } } });
    return { batchNo: batch.batchNo, quarantined, swapped: [...swapped], flagged: [...flagged], received };
  });
}

function fill(template: string, vars: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}

/** WhatsApp notice to each customer who was sent units from a recalled batch. Returns how many were sent. */
export async function sendRecallNotices(batchId: string, template: string): Promise<number> {
  const batch = await db.batch.findUnique({ where: { id: batchId }, include: { variant: { include: { product: { select: { name: true } } } } } });
  if (!batch) throw new Error("That batch no longer exists");
  const allocs = await db.batchAllocation.findMany({
    where: { batch: { variantId: batch.variantId, batchNo: batch.batchNo }, orderItem: { order: { status: { in: NOTICE_STATUSES } } } },
    include: { orderItem: { include: { order: { select: { number: true, shipName: true, shipPhone: true } } } } },
  });
  const seen = new Set<string>();
  let sent = 0;
  for (const a of allocs) {
    const o = a.orderItem.order;
    const key = `${o.shipPhone}|${o.number}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const body = fill(template, {
      name: o.shipName.split(" ")[0] || "there",
      product: batch.variant.product.name,
      pack: batch.variant.label,
      batch: batch.batchNo,
      order: o.number,
    });
    await notify("WHATSAPP", o.shipPhone, "batch_recall", body.slice(0, 1000));
    sent++;
  }
  return sent;
}

/** Lifts a recall. Stock is not restored; staff count and adjust it afterwards. */
export async function liftRecallCore(batchId: string, note: string, actor: string) {
  return db.$transaction(async (tx) => {
    const batch = await tx.batch.findUnique({ where: { id: batchId } });
    if (!batch) throw new Error("That batch no longer exists");
    if (!batch.recalledAt) throw new Error(`Batch ${batch.batchNo} is not recalled`);
    // Lifted for every warehouse's copy, as the recall covered them all.
    const copies = await tx.batch.findMany({ where: { variantId: batch.variantId, batchNo: batch.batchNo, recalledAt: { not: null } }, select: { id: true } });
    for (const c of copies) {
      await tx.batch.update({ where: { id: c.id }, data: { recalledAt: null, recallReason: null } });
      // Zero-quantity ledger row so the history shows when and why the recall was lifted.
      await tx.stockMovement.create({ data: { batchId: c.id, qty: 0, reason: "ADJUST", actor, note: `Recall lifted: ${note}`.slice(0, 300) } });
    }
    return batch;
  });
}
