/**
 * Development seed. Product names and prices follow the current Nutri Foodzee
 * catalogue (Nov 2026). NUTRITION, INGREDIENT AND SHELF-LIFE VALUES ARE PLACEHOLDERS —
 * replace them with the values printed on each pack before going live.
 */
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { gstinCheckChar } from "../src/lib/finance/gstin";
import { canLoadSampleData, SAMPLE_ADMIN_PHONE } from "../src/lib/auth/passwordRules";
import { MAIN_WAREHOUSE_ID } from "../src/lib/inventory/warehouseRules";
import { PRODUCT_COPY } from "./productCopy";

const db = new PrismaClient();

/** Products that have a real photo in public/products/<slug>.webp. */
const PRODUCT_PHOTOS = new Set(["almond-little-hearts", "berrybeet-muesli", "black-rice-choco-crunch", "black-rice-noodles", "blackrice-choco-bites", "noodles-combo-5", "pasta-combo-5", "seven-days-seven-snacks"]);

const SAMPLE_NUTRITION = JSON.stringify([
  { label: "Energy", value: "— kcal" },
  { label: "Protein", value: "— g" },
  { label: "Carbohydrate", value: "— g" },
  { label: "of which sugars", value: "— g" },
  { label: "Dietary fibre", value: "— g" },
  { label: "Total fat", value: "— g" },
  { label: "Sodium", value: "— mg" },
]);

const categories = [
  { slug: "noodles-pasta", name: "Noodles & Pasta", description: "Millet and whole-grain noodles and pasta. No maida, no palm oil." },
  { slug: "breakfast", name: "Healthy Breakfast", description: "Millet flakes, crunch and quick breakfast options." },
  { slug: "muesli", name: "Muesli", description: "Whole-grain muesli with fruits, nuts and seeds." },
  { slug: "snacks", name: "Healthy Snacks", description: "Baked millet snacks and bites for every craving." },
  { slug: "kids-health-mix", name: "Kids Health Mix", description: "Nutritious millet mixes made for growing children." },
  { slug: "health-mix-porridge", name: "Health Mix & Porridges", description: "Traditional multi-millet health mixes and porridges." },
];

type P = {
  slug: string; name: string; cat: string; shortDesc: string; millet: string; tags: string; color: string;
  best?: boolean; combo?: boolean; hsn?: string; gst?: number;
  variants: { label: string; grams: number; mrp: number; price: number }[];
};

const products: P[] = [
  { slug: "black-rice-noodles", name: "Black Rice Noodles", cat: "noodles-pasta", millet: "Black rice", color: "#3b2f3f", best: true,
    shortDesc: "Wholesome black rice noodles with no maida and no palm oil.", tags: "vegan,no-maida,no-palm-oil,high-fibre",
    variants: [{ label: "Pack of 1 – 200 g", grams: 200, mrp: 149, price: 139 }, { label: "Pack of 3 – 600 g", grams: 600, mrp: 447, price: 299 }] },
  { slug: "ragi-noodles", name: "Ragi Noodles", cat: "noodles-pasta", millet: "Ragi (finger millet)", color: "#7a4b32",
    shortDesc: "Finger millet noodles, ready in minutes.", tags: "vegan,no-maida,no-palm-oil,kids",
    variants: [{ label: "Pack of 1 – 200 g", grams: 200, mrp: 129, price: 119 }, { label: "Pack of 3 – 600 g", grams: 600, mrp: 387, price: 299 }] },
  { slug: "foxtail-millet-pasta", name: "Foxtail Millet Pasta", cat: "noodles-pasta", millet: "Foxtail millet", color: "#c9a447",
    shortDesc: "Penne-style pasta made with foxtail millet.", tags: "vegan,no-maida,no-palm-oil",
    variants: [{ label: "Pack of 1 – 200 g", grams: 200, mrp: 129, price: 119 }] },
  { slug: "noodles-combo-5", name: "5 Nutri Foodzee Noodles Combo", cat: "noodles-pasta", millet: "Multi-millet", color: "#5b7a3a", best: true, combo: true,
    shortDesc: "Five assorted millet noodles – 1 kg in total.", tags: "vegan,no-maida,no-palm-oil",
    variants: [{ label: "Combo – 1 kg", grams: 1000, mrp: 645, price: 499 }] },
  { slug: "pasta-combo-5", name: "5 Nutri Foodzee Pasta Combo", cat: "noodles-pasta", millet: "Multi-millet", color: "#b98b2f", best: true, combo: true,
    shortDesc: "Five assorted millet pastas – 1 kg in total.", tags: "vegan,no-maida,no-palm-oil",
    variants: [{ label: "Combo – 1 kg", grams: 1000, mrp: 645, price: 499 }] },
  { slug: "black-rice-choco-crunch", name: "Black Rice Choco Crunch", cat: "breakfast", millet: "Black rice", color: "#4a3328", best: true, hsn: "1904", gst: 18,
    shortDesc: "Chocolatey black rice breakfast crunch.", tags: "kids,no-palm-oil",
    variants: [{ label: "Pack of 1 – 250 g", grams: 250, mrp: 189, price: 159 }] },
  { slug: "berrybeet-muesli", name: "Berrybeet Muesli", cat: "muesli", millet: "Multi-grain", color: "#8c2f4b", best: true, hsn: "1904", gst: 18,
    shortDesc: "Whole-grain muesli with berries and beetroot.", tags: "vegan,high-fibre,no-palm-oil",
    variants: [{ label: "Pack of 1 – 250 g", grams: 250, mrp: 260, price: 229 }, { label: "Pack of 2 – 500 g", grams: 500, mrp: 520, price: 439 }] },
  { slug: "blackrice-choco-bites", name: "Blackrice Choco Bites", cat: "snacks", millet: "Black rice", color: "#2e2226", best: true, hsn: "1904", gst: 18,
    shortDesc: "Crunchy black rice bites coated in chocolate.", tags: "kids,no-palm-oil",
    variants: [{ label: "Pack of 1 – 100 g", grams: 100, mrp: 229, price: 199 }] },
  { slug: "almond-little-hearts", name: "Almond Little Hearts", cat: "snacks", millet: "Multi-millet", color: "#c98a5a", best: true, hsn: "1905", gst: 18,
    shortDesc: "Baked heart-shaped millet biscuits with almonds.", tags: "kids,no-maida,no-palm-oil",
    variants: [{ label: "Jar – 70 g", grams: 70, mrp: 199, price: 129 }] },
  { slug: "seven-days-seven-snacks", name: "7 Days 7 Snacks Combo", cat: "snacks", millet: "Multi-millet", color: "#d07a2c", best: true, combo: true, hsn: "1905", gst: 18,
    shortDesc: "A different healthy millet snack for every day of the week.", tags: "no-maida,no-palm-oil",
    variants: [{ label: "Combo – 7 packs", grams: 700, mrp: 999, price: 799 }] },
  { slug: "kids-health-mix", name: "Kids Health Mix", cat: "kids-health-mix", millet: "Multi-millet", color: "#e0a93b", hsn: "1901", gst: 18,
    shortDesc: "Sprouted multi-millet health mix for children.", tags: "kids,vegan,no-added-sugar",
    variants: [{ label: "Pack of 1 – 250 g", grams: 250, mrp: 249, price: 229 }, { label: "Pack of 1 – 500 g", grams: 500, mrp: 449, price: 399 }] },
  { slug: "multi-millet-health-mix", name: "Multi-Millet Health Mix", cat: "health-mix-porridge", millet: "Multi-millet", color: "#9c7a4a", hsn: "1901", gst: 18,
    shortDesc: "Traditional health mix with millets, pulses and nuts.", tags: "vegan,high-fibre",
    variants: [{ label: "Pack of 1 – 500 g", grams: 500, mrp: 399, price: 349 }, { label: "Pack of 1 – 1 kg", grams: 1000, mrp: 749, price: 649 }] },
  { slug: "ragi-porridge-mix", name: "Ragi Porridge Mix", cat: "health-mix-porridge", millet: "Ragi (finger millet)", color: "#6d4430", hsn: "1901", gst: 18,
    shortDesc: "Ready-to-cook ragi porridge (kanji) mix.", tags: "vegan,high-fibre,kids",
    variants: [{ label: "Pack of 1 – 500 g", grams: 500, mrp: 229, price: 199 }] },
];

async function main() {
  if (!process.env.SEED_CATALOGUE_ONLY && !canLoadSampleData(process.env.DATABASE_URL)) {
    throw new Error("Sample data deletes everything first, so it only loads into a local SQLite file. For a real store use scripts/setup/load-catalogue.ts");
  }
  await db.$transaction([
    db.reviewPhoto.deleteMany(), db.cartSnapshot.deleteMany(), db.businessMember.deleteMany(), db.loyaltyEntry.deleteMany(), db.b2BPayment.deleteMany(), db.batchAllocation.deleteMany(), db.orderEvent.deleteMany(), db.orderItem.deleteMany(), db.order.deleteMany(), db.subscriptionItem.deleteMany(), db.subscription.deleteMany(),
    db.quoteItem.deleteMany(), db.quote.deleteMany(), db.businessAccount.deleteMany(), db.lead.deleteMany(), db.tierPrice.deleteMany(),
    db.batch.deleteMany(), db.review.deleteMany(), db.variant.deleteMany(), db.product.deleteMany(), db.category.deleteMany(),
    db.coupon.deleteMany(), db.serviceable.deleteMany(), db.setting.deleteMany(), db.notification.deleteMany(), db.otpCode.deleteMany(),
  ]);

  // Every batch below sits in the main warehouse, so it has to exist first (same row as ensureMainWarehouse).
  await db.warehouse.upsert({ where: { id: MAIN_WAREHOUSE_ID }, update: {}, create: { id: MAIN_WAREHOUSE_ID, code: "MAIN", name: "Main warehouse", sortOrder: 0 } });

  const catIds: Record<string, string> = {};
  for (const [i, c] of categories.entries()) {
    catIds[c.slug] = (await db.category.create({ data: { ...c, sortOrder: i } })).id;
  }

  const now = new Date();
  const days = (n: number) => new Date(now.getTime() + n * 86400000);
  let skuN = 1;
  for (const p of products) {
    await db.product.create({
      data: {
        slug: p.slug,
        name: p.name,
        categoryId: catIds[p.cat],
        shortDesc: p.shortDesc,
        // Real copy from productCopy.ts where we have it; placeholders otherwise.
        description: PRODUCT_COPY[p.slug]?.description ?? `${p.shortDesc} Made with ${p.millet.toLowerCase()} and whole grains by MM Nutri Foodzee Pvt Ltd, Tiruchengode, Tamil Nadu. [Placeholder copy – replace with final product description.]`,
        ingredients: PRODUCT_COPY[p.slug]?.ingredients ?? "[Placeholder] Replace with the ingredient list printed on the pack.",
        allergens: "[Placeholder] Replace with allergen declaration from the pack.",
        nutrition: SAMPLE_NUTRITION,
        howToCook: PRODUCT_COPY[p.slug]?.howToCook ?? (p.cat === "noodles-pasta" ? "Boil in 2 cups of water for 4–5 minutes, drain, and toss with vegetables and the tastemaker. [Placeholder]" : null),
        storage: "Store in a cool, dry place. Once opened, keep in an airtight container.",
        shelfLifeDays: 180,
        milletType: p.millet,
        tags: p.tags,
        hsnCode: p.hsn ?? "1902",
        gstRatePct: p.gst ?? 12,
        isBestSeller: !!p.best,
        isCombo: !!p.combo,
        imageColor: p.color,
        // Real pack photos taken from the old nutrifoodzee.com shop (public/products/<slug>.webp).
        imageUrl: PRODUCT_PHOTOS.has(p.slug) ? `/products/${p.slug}.webp` : null,
        variants: {
          create: p.variants.map((v, i) => ({
            sku: `NFZ-${String(skuN++).padStart(4, "0")}`,
            label: v.label,
            netGrams: v.grams,
            mrpPaise: v.mrp * 100,
            pricePaise: v.price * 100,
            weightGrams: v.grams + 60,
            sortOrder: i,
            casePack: p.combo ? 6 : v.grams >= 500 ? 12 : 24,
            b2bMinCases: 1,
            batches: {
              create: [
                { batchNo: "B2609A", mfgDate: days(-60), expiryDate: days(120), qtyReceived: 40, qtyOnHand: 40 },
                { batchNo: "B2611A", mfgDate: days(-10), expiryDate: days(170), qtyReceived: 480, qtyOnHand: 480 },
              ],
            },
          })),
        },
      },
    });
  }

  await db.coupon.createMany({
    data: [
      { code: "WELCOME10", description: "10% off your first order (max ₹150)", type: "PERCENT", value: 10, minOrderPaise: 49900, maxDiscountPaise: 15000 },
      { code: "MILLET50", description: "₹50 off on orders above ₹699", type: "FLAT", value: 5000, minOrderPaise: 69900 },
    ],
  });

  await db.serviceable.createMany({
    data: [
      { pincodePrefix: "637", zone: "LOCAL", codAllowed: true, etaDays: 2 }, // Namakkal / Tiruchengode
      { pincodePrefix: "600", zone: "REGIONAL", codAllowed: true, etaDays: 3 }, // Chennai
      { pincodePrefix: "641", zone: "REGIONAL", codAllowed: true, etaDays: 3 }, // Coimbatore
      { pincodePrefix: "560", zone: "REGIONAL", codAllowed: true, etaDays: 3 }, // Bengaluru
      { pincodePrefix: "744", zone: "NATIONAL", codAllowed: false, etaDays: 10 }, // Andaman – prepaid only
    ],
  });

  // Live stores (scripts/setup/load-catalogue.ts) stop here: no sample staff login or test customers.
  if (process.env.SEED_CATALOGUE_ONLY) return console.log(`Loaded ${categories.length} categories, ${products.length} products and 2 coupons`);

  // Staff login for local development only: a new random password each time, printed once below.
  const staffPassword = process.env.SEED_ADMIN_PASSWORD || `dev-${randomBytes(6).toString("hex")}-7`;
  const hash = await bcrypt.hash(staffPassword, 10);
  await db.user.upsert({
    where: { phone: SAMPLE_ADMIN_PHONE },
    update: { role: "ADMIN", password: hash },
    create: { phone: SAMPLE_ADMIN_PHONE, name: "Store Admin", role: "ADMIN", password: hash },
  });

  // ---- B2B sample data (test businesses; GSTINs are made up but pass the check digit) ----
  const gst = (stateCode: string, pan: string) => stateCode + pan + "1Z" + gstinCheckChar(stateCode + pan + "1Z");
  const noodles = await db.variant.findFirstOrThrow({ where: { product: { slug: "black-rice-noodles" } }, orderBy: { sortOrder: "asc" } });
  await db.tierPrice.createMany({
    data: [
      { variantId: noodles.id, tier: "DISTRIBUTOR", pricePaise: 9500 },
      { variantId: noodles.id, tier: "RETAILER", pricePaise: 11200 },
    ],
  });
  const buyer = await db.user.upsert({ where: { phone: "9000000101" }, update: {}, create: { phone: "9000000101", name: "Priya (test)" } });
  await db.businessAccount.create({
    data: {
      userId: buyer.id, businessName: "Sri Murugan Traders (test)", contactName: "Priya", email: "orders@example.com",
      gstin: gst("33", "AAAFS1234K"), tier: "DISTRIBUTOR", status: "APPROVED", approvedAt: new Date(), approvedBy: "seed",
      line1: "14 Market Street", city: "Erode", state: "Tamil Nadu", pincode: "638001", creditLimitPaise: 20000000, creditDays: 30,
    },
  });
  const applicant = await db.user.upsert({ where: { phone: "9000000102" }, update: {}, create: { phone: "9000000102", name: "Anita (test)" } });
  await db.businessAccount.create({
    data: {
      userId: applicant.id, businessName: "FreshMart Supermarket (test)", contactName: "Anita", email: "buying@example.com",
      gstin: gst("29", "AABCF5678L"), tier: "RETAILER", line1: "22 Indiranagar 100 Ft Road", city: "Bengaluru", state: "Karnataka", pincode: "560038",
    },
  });
  await db.lead.create({
    data: { type: "CORPORATE_GIFTING", name: "Ravi (test)", phone: "9000000103", company: "Example Tech Pvt Ltd", city: "Chennai", state: "Tamil Nadu", message: "Diwali hampers for 300 employees" },
  });

  console.log(`Seeded ${categories.length} categories, ${products.length} products, 2 coupons, staff login ${SAMPLE_ADMIN_PHONE} / ${staffPassword} (local only, write it down), test B2B buyer 9000000101 (approved distributor), applicant 9000000102`);
}

main().finally(() => db.$disconnect());
