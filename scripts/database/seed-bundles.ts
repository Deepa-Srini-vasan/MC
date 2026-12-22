/**
 * Adds an example build-your-own box, switched OFF, so staff can see how one is set up
 * (Admin → Build-a-box). Safe to run more than once (skips it if the web address exists).
 *
 *   npx tsx scripts/database/seed-bundles.ts
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const snacks = await db.category.findUnique({ where: { slug: "snacks" } });
  if (!snacks) {
    console.log("No “snacks” category found; nothing to add.");
    return;
  }
  const slug = "snack-box-any-5";
  if (await db.bundle.findUnique({ where: { slug } })) {
    console.log(`Box “${slug}” already exists; skipped.`);
    return;
  }
  const b = await db.bundle.create({
    data: {
      slug,
      name: "Snack box — any 5",
      description: "Pick any 5 healthy millet snack packs for one box price. Mix flavours or double up on a favourite.",
      pricing: "FIXED_PRICE",
      value: 49900, // ₹499 for the box (GST included)
      boxSize: 5,
      categoryIds: snacks.id,
      productIds: "",
      maxPerItem: 3,
      isActive: false,
      sortOrder: 0,
    },
  });
  console.log(`Added example box “${b.name}” (switched off).`);
}

main().finally(() => db.$disconnect());
