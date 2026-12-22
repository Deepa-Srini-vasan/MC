/**
 * Adds two example automatic offers, switched OFF, so staff can see how they're set up.
 * Safe to run more than once (skips offers that already exist by name).
 *
 *   npx tsx scripts/database/seed-offers.ts
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const noodles = await db.category.findUnique({ where: { slug: "noodles-pasta" } });
  const porridge = await db.variant.findFirst({ where: { product: { slug: { contains: "ragi-porridge" } } }, orderBy: { sortOrder: "asc" } })
    ?? (await db.variant.findFirst({ where: { product: { name: { contains: "Ragi Porridge" } } }, orderBy: { sortOrder: "asc" } }));

  const examples = [
    noodles && {
      name: "Example: Buy 2 Get 1 on noodles",
      label: "Buy 2 Get 1 Free on noodles",
      type: "BUY_X_GET_Y", buyQty: 2, getQty: 1, appliesTo: "CATEGORY", targetIds: noodles.id, priority: 10,
    },
    porridge && {
      name: "Example: Free Ragi Porridge Mix above ₹999",
      label: "Free Ragi Porridge Mix on orders above ₹999",
      type: "FREE_GIFT", minCartPaise: 99900, giftVariantId: porridge.id, appliesTo: "ALL", priority: 0,
    },
  ].filter((x): x is NonNullable<typeof x> => !!x);

  for (const e of examples) {
    if (await db.offer.findFirst({ where: { name: e.name } })) {
      console.log(`exists: ${e.name}`);
      continue;
    }
    await db.offer.create({ data: { ...e, isActive: false } });
    console.log(`added (off): ${e.name}`);
  }
}

main().finally(() => db.$disconnect());
