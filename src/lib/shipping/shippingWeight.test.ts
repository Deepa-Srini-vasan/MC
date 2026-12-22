import { test } from "node:test";
import assert from "node:assert/strict";
import { weightedFee } from "@/lib/shipping/shippingRuleMatch";

const slab = { slabGrams: 500, perSlabPaise: 2000 };

test("flat fee when the per-slab charge or slab size is 0", () => {
  assert.equal(weightedFee(6000, 3000, { slabGrams: 500, perSlabPaise: 0 }), 6000);
  assert.equal(weightedFee(6000, 3000, { slabGrams: 0, perSlabPaise: 2000 }), 6000);
});

test("first slab is covered by the base fee", () => {
  assert.equal(weightedFee(6000, 1, slab), 6000);
  assert.equal(weightedFee(6000, 500, slab), 6000);
});

test("each further slab or part adds the per-slab charge", () => {
  assert.equal(weightedFee(6000, 501, slab), 8000);
  assert.equal(weightedFee(6000, 1000, slab), 8000);
  assert.equal(weightedFee(6000, 1001, slab), 10000);
  assert.equal(weightedFee(6000, 2400, slab), 14000);
});

test("no weight or a negative base fee", () => {
  assert.equal(weightedFee(6000, 0, slab), 6000);
  assert.equal(weightedFee(-5, 900, slab), 2000);
});
