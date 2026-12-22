import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanMaterial, daysOfCover, packagingNeeded, stockState, usageNote } from "@/lib/orders/packagingRules";

test("what an order needs", () => {
  const materials = [
    { id: "pouch", perOrder: 0, isActive: true },
    { id: "box", perOrder: 1, isActive: true },
    { id: "tape", perOrder: 2, isActive: true },
    { id: "old", perOrder: 1, isActive: false },
  ];
  const uses = [
    { materialId: "pouch", variantId: "v1", qtyPerUnit: 1 },
    { materialId: "pouch", variantId: "v2", qtyPerUnit: 2 },
    { materialId: "old", variantId: "v1", qtyPerUnit: 5 },
  ];
  const need = packagingNeeded([{ variantId: "v1", qty: 3 }, { variantId: "v2", qty: 1 }, { variantId: "v9", qty: 4 }], uses, materials);
  assert.deepEqual(Object.fromEntries(need), { pouch: 5, box: 1, tape: 2 });
  assert.equal(packagingNeeded([], uses, materials).size, 0);
});

test("cover, state, note", () => {
  assert.equal(daysOfCover(100, 0), null);
  assert.equal(daysOfCover(100, 300), 10);
  assert.equal(daysOfCover(-5, 30), 0);
  assert.equal(stockState({ onHand: -1, reorderAt: 10 }), "short");
  assert.equal(stockState({ onHand: 0, reorderAt: 10 }), "out");
  assert.equal(stockState({ onHand: 10, reorderAt: 10 }), "low");
  assert.equal(stockState({ onHand: 11, reorderAt: 10 }), "ok");
  assert.equal(usageNote([{ name: "Pouch", unit: "pcs", qty: 3 }, { name: "Tape", unit: "m", qty: 2 }]), "Pouch × 3 · Tape × 2 m");
});

test("material form", () => {
  const ok = cleanMaterial({ name: "  Printed  pouch 200g ", unit: "PCS", reorderAt: "500", perOrder: "", cost: "2.50" });
  assert.deepEqual(ok, { ok: { name: "Printed pouch 200g", unit: "pcs", reorderAt: 500, perOrder: 0, costPaise: 250, sortOrder: 0 } });
  assert.ok("error" in cleanMaterial({ name: "x" }));
  assert.ok("error" in cleanMaterial({ name: "Box", reorderAt: "-1" }));
  assert.ok("error" in cleanMaterial({ name: "Box", perOrder: "1.5" }));
  assert.ok("error" in cleanMaterial({ name: "Box", cost: "0" }));
  assert.ok("error" in cleanMaterial({ name: "Box", cost: "2.555" }));
  assert.ok("error" in cleanMaterial({ name: "Box", unit: "pcs<script>" }));
});
