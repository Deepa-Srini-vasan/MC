import { test } from "node:test";
import assert from "node:assert/strict";
import { marketplaceRows, amazonPriceQuantity, flipkartStockPrice } from "@/lib/catalog/marketplaceExport";

const products = [{
  id: "p", slug: "ragi", name: "Ragi Noodles", shortDesc: "", description: "", category: "Noodles", imageUrl: null, milletType: null, isBestSeller: false, isCombo: false,
  variants: [
    { id: "v1", sku: "NFZ-0002", label: "200 g", mrpPaise: 12500, pricePaise: 11900, weightGrams: 200, stock: 30 },
    { id: "v2", sku: "NFZ-0003", label: "600 g", mrpPaise: 31000, pricePaise: 29900, weightGrams: 600, stock: 3 },
  ],
}];

test("marketplace: buffer, mark-up capped at MRP, file formats", () => {
  const o = { bufferUnits: 5, markupPct: 10, handlingDays: 2 };
  const rows = marketplaceRows(products, o);
  assert.deepEqual(rows.map((r) => [r.sku, r.price, r.qty]), [["NFZ-0002", 125, 25], ["NFZ-0003", 310, 0]]);
  const amz = amazonPriceQuantity(rows, o).split("\n");
  assert.equal(amz[0].split("\t")[0], "sku");
  assert.equal(amz[1], "NFZ-0002\t125.00\t\t\t25\t2\t");
  assert.match(flipkartStockPrice(rows), /NFZ-0003,Ragi Noodles 600 g,310.00,310.00,0/);
});
