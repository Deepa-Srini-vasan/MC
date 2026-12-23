import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** A brand-new database: the sample data loads, and stock can be imported before anyone opens the Warehouses page. */
const dir = mkdtempSync(path.join(tmpdir(), "nfz-fresh-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db").replace(/\\/g, "/")}`;
const run = (cmd: string) => execSync(cmd, { stdio: "pipe", env: process.env });
let db: typeof import("@/lib/core/db")["db"];

before(async () => {
  run("npx prisma db push --skip-generate");
  db = (await import("@/lib/core/db")).db;
});
after(async () => {
  await db?.$disconnect();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test("stock import works on a store that has no warehouse yet", async () => {
  const { apply, parseCsv, templateRows, COLUMNS } = await import("@/lib/core/csvImport");
  const c = await db.category.create({ data: { slug: "c", name: "C" } });
  await db.product.create({
    data: { slug: "p", name: "P", categoryId: c.id, shortDesc: "x", description: "x", ingredients: "x", allergens: "x", nutrition: "[]", storage: "x", shelfLifeDays: 180, milletType: "x", tags: "", hsnCode: "1902", gstRatePct: 5, variants: { create: { sku: "ZZ-1", label: "1", netGrams: 100, mrpPaise: 100, pricePaise: 100, weightGrams: 120 } } },
  });
  assert.equal(await db.warehouse.count(), 0);
  const value: Record<string, string> = { sku: "ZZ-1", batchNo: "B1", qty: "12", mfgDate: "2026-11-01", expiryDate: "2027-11-01" };
  const header = templateRows("STOCK").header;
  const csv = `${header.join(",")}\n${COLUMNS.STOCK.map((s) => value[s.key] ?? "").join(",")}`;
  await db.$transaction((tx) => apply("STOCK", tx, parseCsv(csv), { fileName: "stock.csv", actor: "test" }));
  assert.deepEqual((await db.batch.findMany({ select: { batchNo: true, qtyOnHand: true, warehouseId: true } })), [{ batchNo: "B1", qtyOnHand: 12, warehouseId: "main" }]);
});

test("the sample data loads, and can be loaded again", async () => {
  await db.warehouse.deleteMany({ where: { batches: { none: {} } } });
  for (let i = 0; i < 2; i++) run("npx tsx prisma/seed.ts");
  assert.ok((await db.product.count()) >= 13);
  assert.ok((await db.batch.count()) > 0);
  assert.equal(await db.warehouse.count({ where: { id: "main", isActive: true } }), 1);
});
