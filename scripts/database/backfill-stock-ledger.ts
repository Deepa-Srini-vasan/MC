/**
 * One-time backfill of the stock movement ledger for batches created before it existed.
 *
 *   npx tsx scripts/database/backfill-stock-ledger.ts          (dry run: prints what it would write)
 *   npx tsx scripts/database/backfill-stock-ledger.ts --apply  (writes the rows)
 *
 * For every batch that has no movements yet it writes:
 *   RECEIVE  +qtyReceived              (dated when the batch was created)
 *   SALE     -qty per order allocation (dated when the order was placed)
 *   ADJUST   ±difference "opening balance correction" when the above doesn't add up to qtyOnHand
 * Batches that already have movements are skipped, so running it twice is safe.
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const apply = process.argv.includes("--apply");

async function main() {
  const batches = await db.batch.findMany({
    include: {
      _count: { select: { movements: true } },
      variant: { select: { sku: true } },
      allocations: { include: { orderItem: { select: { order: { select: { id: true, number: true, createdAt: true } } } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  let done = 0, skipped = 0, corrected = 0, rows = 0;
  for (const b of batches) {
    if (b._count.movements > 0) { skipped++; continue; }
    const data: { batchId: string; qty: number; reason: string; orderId?: string; note: string; actor: string; createdAt: Date }[] = [
      { batchId: b.id, qty: b.qtyReceived, reason: "RECEIVE", note: "Opening balance (ledger backfill)", actor: "system", createdAt: b.createdAt },
    ];
    for (const a of b.allocations) {
      const o = a.orderItem.order;
      data.push({ batchId: b.id, qty: -a.qty, reason: "SALE", orderId: o.id, note: "Ledger backfill", actor: "system", createdAt: o.createdAt > b.createdAt ? o.createdAt : b.createdAt });
    }
    const sum = data.reduce((s, m) => s + m.qty, 0);
    const diff = b.qtyOnHand - sum;
    if (diff !== 0) {
      corrected++;
      data.push({ batchId: b.id, qty: diff, reason: "ADJUST", note: "Opening balance correction (ledger backfill)", actor: "system", createdAt: new Date() });
      console.log(`  ${b.variant.sku} ${b.batchNo}: received ${b.qtyReceived}, allocated ${b.qtyReceived - sum}, on hand ${b.qtyOnHand} → correction ${diff > 0 ? "+" : ""}${diff}`);
    }
    if (apply) await db.stockMovement.createMany({ data });
    rows += data.length;
    done++;
  }
  console.log(`${apply ? "Wrote" : "Would write"} ${rows} movements for ${done} batches (${corrected} needed an opening balance correction); ${skipped} batches already had a ledger.`);
  if (!apply) console.log("Dry run only. Re-run with --apply to write.");
}

main().finally(() => db.$disconnect());
