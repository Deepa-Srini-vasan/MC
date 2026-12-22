import { test } from "node:test";
import assert from "node:assert/strict";
import { PRODUCT_FIELDS, VARIANT_FIELDS, changeSummary, diffFields, mergeChanges, reviveChanges, showValue, splitProductSave, splitVariantSave, staleFields } from "@/lib/catalog/productApprovalRules";

const live = { name: "Ragi noodles", shortDesc: "Tasty", isActive: true, publishAt: null, imageUrl: null };

test("diff and merge", () => {
  const d = diffFields(live, { ...live, name: "Ragi noodles 2", imageUrl: "", publishAt: new Date("2026-12-10T04:30:00Z") }, PRODUCT_FIELDS);
  assert.deepEqual(d.changes, { name: "Ragi noodles 2", publishAt: "2026-12-10T04:30:00.000Z" });
  assert.deepEqual(d.before, { name: "Ragi noodles", publishAt: null });
  const m = mergeChanges(d, { changes: { name: "Ragi noodles", shortDesc: "New" }, before: { name: "Ragi noodles 2", shortDesc: "Tasty" } });
  assert.deepEqual(m, { changes: { publishAt: "2026-12-10T04:30:00.000Z", shortDesc: "New" }, before: { publishAt: null, shortDesc: "Tasty" } });
  assert.ok(reviveChanges(m.changes).publishAt instanceof Date);
  assert.deepEqual(staleFields({ ...live, shortDesc: "Changed meanwhile" }, m.before), ["shortDesc"]);
});

test("product saves: hidden applies, live holds, going live holds, hiding applies", () => {
  const hidden = { ...live, isActive: false };
  assert.deepEqual(splitProductSave(hidden, { ...hidden, name: "X" }), { now: { name: "X" }, held: null });
  assert.deepEqual(splitProductSave(hidden, { ...hidden, name: "X", isActive: true }), { now: { name: "X" }, held: { changes: { isActive: true }, before: { isActive: false } } });
  assert.deepEqual(splitProductSave(live, { ...live, name: "X" }), { now: {}, held: { changes: { name: "X" }, before: { name: "Ragi noodles" } } });
  assert.deepEqual(splitProductSave(live, { ...live, name: "X", isActive: false }), { now: { name: "X", isActive: false }, held: null });
  assert.deepEqual(splitProductSave(live, { ...live }), { now: {}, held: null });
});

test("pack size saves", () => {
  const v = { label: "200 g", sku: "A", pricePaise: 12000, mrpPaise: 15000, isActive: true };
  assert.deepEqual(splitVariantSave(true, v, { ...v, label: "250 g", pricePaise: 11000 }), { now: { label: "250 g", sku: "A" }, held: { changes: { pricePaise: 11000 }, before: { pricePaise: 12000 } } });
  assert.equal(splitVariantSave(false, v, { ...v, pricePaise: 11000 }).held, null);
  assert.deepEqual(splitVariantSave(true, v, { ...v, pricePaise: 11000, isActive: false }).now.pricePaise, 11000);
  assert.deepEqual(splitVariantSave(true, { ...v, isActive: false }, { ...v }).held, { changes: { isActive: true }, before: { isActive: false } });
  assert.deepEqual(splitVariantSave(true, v, { ...v, label: "x" }), { now: { label: "x", sku: "A" }, held: null });
});

test("display", () => {
  assert.equal(showValue("pricePaise", 11050), "₹110.50");
  assert.equal(showValue("isVeg", false), "No");
  assert.equal(showValue("nutrition", '[{"label":"Energy","value":"352 kcal"}]'), "Energy 352 kcal");
  assert.equal(showValue("categoryId", "c1", { category: { c1: "Noodles" } }), "Noodles");
  assert.equal(showValue("allergens", null), "(empty)");
  assert.equal(changeSummary({ pricePaise: 11000, isActive: true }, { pricePaise: 12000, isActive: false }, VARIANT_FIELDS), "Price ₹120 → ₹110, make on sale");
  assert.equal(changeSummary({ name: "X" }, { name: "Y" }, PRODUCT_FIELDS), "Name");
});
