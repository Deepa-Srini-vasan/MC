/**
 * Production planning (src/lib/inventory/productionPlan.ts). Run: npx tsx --test src/lib/inventory/productionPlan.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultBatchNo, planVariant, sellableBeforeExpiry } from "@/lib/inventory/productionPlan";

const S = { salesDays: 30, leadDays: 3, coverDays: 30 };

test("stock that would expire before it sells doesn't count", () => {
  // 10 a day. 100 units expiring in 5 days: only 50 sell. 300 expiring in 60 days: all sell.
  assert.equal(sellableBeforeExpiry([{ qty: 100, daysLeft: 5 }, { qty: 300, daysLeft: 60 }], 10), 350);
  // Later batch waits behind the earlier one: 300 + 300 with 40 days left → only 400 sell.
  assert.equal(sellableBeforeExpiry([{ qty: 300, daysLeft: 40 }, { qty: 300, daysLeft: 40 }], 10), 400);
  assert.equal(sellableBeforeExpiry([{ qty: 50, daysLeft: 10 }], 0), 0);
});

test("suggests enough for lead time plus cover, rounded to cases", () => {
  // 300 sold in 30 days = 10/day. Target 330. 100 sellable, 0 planned → need 230 → cases of 24 → 240.
  const r = planVariant({ sold: 300, batches: [{ qty: 100, daysLeft: 120 }], planned: 0, shelfLifeDays: 180, casePack: 24 }, S);
  assert.equal(r.ratePerDay, 10);
  assert.equal(r.coverDays, 10);
  assert.equal(r.suggested, 240);
  assert.equal(r.status, "low");
});

test("runs already planned are taken off; plenty of stock suggests nothing", () => {
  assert.equal(planVariant({ sold: 300, batches: [{ qty: 100, daysLeft: 120 }], planned: 230, shelfLifeDays: 180, casePack: 1 }, S).suggested, 0);
  const ok = planVariant({ sold: 300, batches: [{ qty: 600, daysLeft: 150 }], planned: 0, shelfLifeDays: 180, casePack: 1 }, S);
  assert.equal(ok.suggested, 0);
  assert.equal(ok.status, "ok");
});

test("short shelf life caps the batch; nearly out is urgent", () => {
  // 20/day, 60-day shelf life → at most 600 per batch even though 33 days of cover needs 660.
  const r = planVariant({ sold: 600, batches: [], planned: 0, shelfLifeDays: 60, casePack: 1 }, S);
  assert.equal(r.suggested, 600);
  assert.equal(r.status, "urgent");
});

test("no sales: nothing suggested, all stock shown as at risk", () => {
  const r = planVariant({ sold: 0, batches: [{ qty: 40, daysLeft: 20 }], planned: 0, shelfLifeDays: 180, casePack: 12 }, S);
  assert.deepEqual([r.suggested, r.status, r.atRisk, r.coverDays], [0, "no_sales", 40, null]);
});

test("batch numbers", () => {
  assert.equal(defaultBatchNo("PR-0007", new Date("2026-12-07T05:00:00Z")), "P0007-261207");
});
