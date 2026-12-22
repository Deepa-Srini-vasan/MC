/**
 * Affiliate commission rules (src/lib/marketing/affiliateRules.ts).
 * Run: npx tsx --test src/lib/marketing/affiliates.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { APPROVE_AFTER_DAYS, cleanCode, commissionAmount, commissionBase, commissionTotals, isOwnOrder, nextCommission, AFFILIATE_CODE_RE } from "@/lib/marketing/affiliateRules";

const DAY = 86_400_000;
const now = new Date("2026-12-03T10:00:00Z");
const pending = { status: "PENDING", basePaise: 100_000, pct: 10 };
const delivered = (daysAgo: number, refundedPaise = 0) => ({ status: "DELIVERED", deliveredAt: new Date(+now - daysAgo * DAY), refundedPaise });

test("base is goods after discounts; fees are left out by design", () => {
  assert.equal(commissionBase({ subtotalPaise: 120_000, discountPaise: 20_000 }), 100_000);
  assert.equal(commissionBase({ subtotalPaise: 10_000, discountPaise: 20_000 }), 0);
  assert.equal(commissionAmount(99_999, 7.5), 7500);
});

test("pending until delivered and the return window is over", () => {
  assert.equal(nextCommission(pending, { status: "SHIPPED", deliveredAt: null, refundedPaise: 0 }, 0, now), null);
  assert.equal(nextCommission(pending, delivered(APPROVE_AFTER_DAYS - 1), 0, now), null);
  assert.deepEqual(nextCommission(pending, delivered(APPROVE_AFTER_DAYS), 0, now), { status: "APPROVED", basePaise: 100_000, amountPaise: 10_000 });
});

test("an open return holds it; refunds reduce it; a full refund voids it", () => {
  assert.equal(nextCommission(pending, delivered(10), 1, now), null);
  assert.deepEqual(nextCommission(pending, delivered(10, 40_000), 0, now), { status: "APPROVED", basePaise: 60_000, amountPaise: 6_000 });
  assert.equal(nextCommission(pending, delivered(10, 100_000), 0, now)?.status, "VOID");
});

test("cancelled, RTO and refunded orders void it; paid and void ones never change", () => {
  for (const s of ["CANCELLED", "RTO", "REFUNDED"]) assert.equal(nextCommission(pending, { status: s, deliveredAt: null, refundedPaise: 0 }, 0, now)?.status, "VOID", s);
  assert.equal(nextCommission({ ...pending, status: "PAID" }, { status: "CANCELLED", deliveredAt: null, refundedPaise: 0 }, 0, now), null);
  assert.equal(nextCommission({ ...pending, status: "VOID" }, delivered(30), 0, now), null);
});

test("the partner's own orders are spotted by mobile number", () => {
  assert.equal(isOwnOrder("98765 43210", ["+919876543210", "9000000000"]), true);
  assert.equal(isOwnOrder("9876543210", ["9123456780"]), false);
  assert.equal(isOwnOrder(null, ["9876543210"]), false);
});

test("totals leave out void rows", () => {
  const t = commissionTotals([
    { status: "PENDING", amountPaise: 100, basePaise: 1000 },
    { status: "APPROVED", amountPaise: 200, basePaise: 2000 },
    { status: "PAID", amountPaise: 300, basePaise: 3000 },
    { status: "VOID", amountPaise: 0, basePaise: 9999 },
  ]);
  assert.deepEqual(t, { orders: 3, salesPaise: 6000, pendingPaise: 100, earnedPaise: 200, paidPaise: 300 });
});

test("codes", () => {
  assert.equal(cleanCode(" priya-10 "), "PRIYA10");
  assert.ok(AFFILIATE_CODE_RE.test("PRIYA10"));
  assert.ok(!AFFILIATE_CODE_RE.test("AB1"));
});
