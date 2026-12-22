/**
 * EMI estimates (src/lib/payments/emi.ts). Run: npx tsx --test src/lib/payments/emi.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { emiConfigFrom, emiFrom, emiPlans, monthlyEmi } from "@/lib/payments/emi";

const cfg = emiConfigFrom({ emiOn: 1, emiMinPaise: 300_000, emiRatePct: 16, payLaterOn: 1 });

test("reducing-balance instalment, rounded up to a rupee", () => {
  // ₹12,000 at 12% a year over 12 months is ₹1,066.19 → ₹1,067.
  assert.equal(monthlyEmi(1_200_000, 12, 12), 106_700);
  // No interest: an even split, rounded up.
  assert.equal(monthlyEmi(1_000_000, 0, 3), 333_400);
  assert.equal(monthlyEmi(0, 16, 6), 0);
});

test("plans only above the minimum and when switched on", () => {
  assert.deepEqual(emiPlans(299_900, cfg), []);
  assert.equal(emiPlans(300_000, cfg).length, 4);
  assert.deepEqual(emiPlans(500_000, { ...cfg, on: false }), []);
  assert.equal(emiFrom(299_900, cfg), null);
});

test("longest plan is the lowest monthly figure and costs the most interest", () => {
  const plans = emiPlans(600_000, cfg);
  assert.equal(emiFrom(600_000, cfg), plans[plans.length - 1].monthlyPaise);
  assert.ok(plans[0].interestPaise < plans[3].interestPaise);
  assert.ok(plans.every((p) => p.monthlyPaise * p.months >= 600_000));
});

test("settings are kept in a sensible range", () => {
  const c = emiConfigFrom({ emiOn: 0, emiMinPaise: 5, emiRatePct: 99, payLaterOn: 0 });
  assert.equal(c.on, false);
  assert.equal(c.minPaise, 100_000);
  assert.equal(c.ratePct, 48);
  assert.equal(c.payLater, false);
});
