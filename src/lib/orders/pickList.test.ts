import { test } from "node:test";
import assert from "node:assert/strict";
import { pickLines } from "@/lib/orders/pickList";

test("pick list adds up packs per SKU and batch across orders", () => {
  const e1 = new Date("2027-03-01"), e2 = new Date("2027-01-01");
  const lines = pickLines([
    { sku: "NFZ-0002", productName: "Ragi Noodles", variantLabel: "200 g", qty: 2, orderNumber: "A", allocations: [{ qty: 2, batchNo: "B1", expiryDate: e1 }] },
    { sku: "NFZ-0001", productName: "Muesli", variantLabel: "500 g", qty: 1, orderNumber: "A", allocations: [] },
    { sku: "NFZ-0002", productName: "Ragi Noodles", variantLabel: "200 g", qty: 3, orderNumber: "B", allocations: [{ qty: 1, batchNo: "B1", expiryDate: e1 }, { qty: 2, batchNo: "B0", expiryDate: e2 }] },
  ]);
  assert.deepEqual(lines.map((l) => [l.sku, l.qty, l.orders.join("+")]), [["NFZ-0001", 1, "A"], ["NFZ-0002", 5, "A+B"]]);
  assert.deepEqual(lines[1].batches.map((b) => [b.batchNo, b.qty]), [["B0", 2], ["B1", 3]]);
});
