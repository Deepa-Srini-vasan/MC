import { test } from "node:test";
import assert from "node:assert/strict";
import { slabsFrom, slabPctFor, nextSlab, slabUnitPaise } from "@/lib/b2b/b2bSlabs";

const s = slabsFrom({ b2bSlab1Cases: 10, b2bSlab1Pct: 2, b2bSlab2Cases: 25, b2bSlab2Pct: 4, b2bSlab3Cases: 50, b2bSlab3Pct: 0 });

test("slabs: off when 0%, highest reached slab applies", () => {
  assert.deepEqual(s, [{ minCases: 10, pct: 2 }, { minCases: 25, pct: 4 }]);
  assert.equal(slabPctFor(9, s), 0);
  assert.equal(slabPctFor(10, s), 2);
  assert.equal(slabPctFor(60, s), 4);
  assert.deepEqual(nextSlab(12, s), { minCases: 25, pct: 4 });
  assert.equal(nextSlab(30, s), null);
  assert.equal(slabUnitPaise(10000, 2), 9800);
  assert.equal(slabUnitPaise(10000, 0), 10000);
});
