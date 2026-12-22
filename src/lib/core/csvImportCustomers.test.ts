import { test } from "node:test";
import assert from "node:assert/strict";
import { importPhone, matchState, parseCsv, mapHeader } from "@/lib/core/csvImport";

test("importPhone accepts common Indian formats", () => {
  assert.equal(importPhone("+91 98765 43210"), "9876543210");
  assert.equal(importPhone("09876543210"), "9876543210");
  assert.equal(importPhone("919876543210"), "9876543210");
  assert.equal(importPhone("9876543210.0"), "9876543210"); // Excel number cell
  assert.equal(importPhone("5876543210"), null);
  assert.equal(importPhone("98765"), null);
});

test("matchState understands names, codes and old spellings", () => {
  assert.equal(matchState("tamil nadu"), "Tamil Nadu");
  assert.equal(matchState("TN"), "Tamil Nadu");
  assert.equal(matchState("IN-KA"), "Karnataka");
  assert.equal(matchState("Tamilnadu"), "Tamil Nadu");
  assert.equal(matchState("Orissa"), "Odisha");
  assert.equal(matchState("Atlantis"), null);
});

test("Shopify customer export headings are recognised", () => {
  const csv = "First Name,Last Name,Email,Accepts Email Marketing,Default Address Address1,Default Address City,Default Address Province Code,Default Address Zip,Phone\nPriya,R,p@x.in,yes,12 3rd St,Chennai,TN,600040,+919876543210\n";
  const { index, ignored } = mapHeader("CUSTOMERS", parseCsv(csv).header);
  assert.deepEqual(Object.keys(index).sort(), ["city", "email", "firstName", "lastName", "line1", "marketing", "phone", "pincode", "state"].sort());
  assert.deepEqual(ignored, []);
});
