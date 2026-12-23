/**
 * Loads the store's categories, products, coupons and delivery areas into an EMPTY database. It never changes a store
 * that already has products, and leaves out the sample staff login, test businesses and test enquiry of prisma/seed.ts.
 *   npx tsx scripts/setup/load-catalogue.ts                 load the catalogue if there are no products
 *   npx tsx scripts/setup/load-catalogue.ts --count-admins  print how many admins there are
 */
import { PrismaClient } from "@prisma/client";

async function main() {
  const db = new PrismaClient();
  const [products, users, orders, admins] = await Promise.all([db.product.count(), db.user.count(), db.order.count(), db.user.count({ where: { role: "ADMIN" } })]);
  await db.$disconnect();
  if (process.argv.includes("--count-admins")) return console.log(admins);
  if (products + users + orders > 0) return console.log("The store already has data; the catalogue was left as it is.");
  process.env.SEED_CATALOGUE_ONLY = "1";
  await import("../../prisma/seed");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
