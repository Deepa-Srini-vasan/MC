/**
 * One-time backfill of Order.deliveredAt for orders staff marked delivered by hand before the
 * delivery date was saved on every DELIVERED move (no messages are sent).
 *
 *   npx tsx scripts/database/backfill-delivered-at.ts          (dry run: prints what would change)
 *   npx tsx scripts/database/backfill-delivered-at.ts --apply  (saves the dates)
 *
 * The date is taken from the order's first "Delivered" history entry. Orders without one are listed
 * and left alone. Running it again is safe: orders that have a date are skipped.
 */
import { db } from "../../src/lib/core/db";

const apply = process.argv.includes("--apply");

async function main() {
  const orders = await db.order.findMany({
    where: { deliveredAt: null, events: { some: { status: "DELIVERED" } } },
    select: { id: true, number: true, events: { where: { status: "DELIVERED" }, orderBy: { createdAt: "asc" }, take: 1, select: { createdAt: true } } },
  });
  for (const o of orders) {
    const at = o.events[0].createdAt;
    console.log(`${o.number}: delivered ${at.toISOString()}`);
    if (apply) await db.order.update({ where: { id: o.id }, data: { deliveredAt: at } });
  }
  const noEvent = await db.order.findMany({
    where: { deliveredAt: null, status: { in: ["DELIVERED", "RETURN_REQUESTED", "RETURNED"] }, events: { none: { status: "DELIVERED" } } },
    select: { number: true },
  });
  if (noEvent.length) console.log(`No "Delivered" history entry (left alone): ${noEvent.map((o) => o.number).join(", ")}`);
  console.log(`${orders.length} order${orders.length === 1 ? "" : "s"} ${apply ? "updated" : "would be updated (dry run; add --apply)"}.`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
