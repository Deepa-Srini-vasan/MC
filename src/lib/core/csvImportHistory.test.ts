import { test } from "node:test";
import assert from "node:assert/strict";
import { historyDate, itemText, mapHeader, parseCsv, reviewShown } from "@/lib/core/csvImport";

test("history import: Shopify order export headings, best duplicate column wins", () => {
  const csv = "Name,Email,Financial Status,Paid at,Fulfillment Status,Created at,Total,Lineitem quantity,Lineitem name,Billing Name,Billing Phone,Shipping Phone,Phone\n";
  const { index, ignored } = mapHeader("ORDERS", parseCsv(csv + "#1,a,paid,x,y,2025-01-01,1,1,a,b,9876543210,,\n").header);
  assert.deepEqual(Object.keys(index).sort(), ["customer", "date", "item", "number", "phone", "qty", "status", "total"].sort());
  assert.equal(index.date, 5); // "Created at" (order date) beats "Paid at", though it comes later
  assert.equal(index.phone, 12); // "Phone" beats Billing / Shipping Phone
  assert.ok(!ignored.includes("Created at"));
});

test("history import: blank preferred cell falls back to the next matching column", () => {
  const csv = "Name,Paid at,Created at,Phone\n#2,,2025-02-01,9876543210\n";
  const parsed = parseCsv(csv);
  const { alts } = mapHeader("ORDERS", parsed.header);
  assert.deepEqual(alts.date, [2, 1]); // Created at first, Paid at as the fallback
});

test("history import: standard Judge.me export uses the product handle, not product_id", () => {
  const { index, alts } = mapHeader("REVIEWS", parseCsv("title,body,rating,review_date,source,curated,reviewer_name,reviewer_email,product_id,product_handle\nx,y,5,2025-01-01,web,ok,a,b,7012345678901,ragi-noodles\n").header);
  assert.equal(index.product, 9);
  assert.deepEqual(alts.product, [9, 8]);
});

test("history import: dates with Shopify time zones, item text", () => {
  const d = historyDate("2025-03-05 14:22:10 +0530");
  assert.ok(d instanceof Date && d.toISOString().startsWith("2025-03-05"));
  assert.equal(typeof historyDate("not a date"), "string");
  assert.equal(itemText("Ragi Noodles", 2), "Ragi Noodles × 2");
  assert.equal(itemText("Ragi Noodles", 1), "Ragi Noodles");
});

test("history import: Judge.me review headings", () => {
  const { index } = mapHeader("REVIEWS", parseCsv("title,body,rating,review_date,reviewer_name,reviewer_email,product_handle,curated\nx,y,5,2025-01-01,a,b,c,ok\n").header);
  assert.deepEqual(Object.keys(index).sort(), ["approved", "body", "date", "email", "name", "product", "rating", "title"].sort());
});

test("history import: review visibility values", () => {
  assert.equal(reviewShown(undefined), true);
  assert.equal(reviewShown("ok"), true);
  assert.equal(reviewShown("not-yet"), false);
  assert.equal(reviewShown("spam"), false);
  assert.equal(reviewShown("no"), false);
  assert.equal(reviewShown("yes"), true);
});
