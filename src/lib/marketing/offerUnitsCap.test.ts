import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateOffer, isLive, unitsLeft, type OfferRule } from "@/lib/marketing/offers";

// Near-expiry clearance (QA-096): 20% off one pack, capped at the batch's units.
const rule = (x: Partial<OfferRule> = {}): OfferRule => ({
  id: "c1", name: "Clearance", label: "20% off", type: "PRODUCT_PERCENT", value: 20, maxDiscountPaise: null, minCartPaise: 0,
  appliesTo: "VARIANT", targetIds: "v1", buyQty: 0, getQty: 0, giftVariantId: null, stackWithCoupon: false, firstOrderOnly: false,
  tiers: "", priority: 0, usageLimit: null, usedCount: 0, startsAt: null, endsAt: null, isActive: true, ...x,
});
const line = (qty: number, unitPaise = 50000) => ({ variantId: "v1", productId: "p1", categoryId: "c", qty, unitPaise, linePaise: qty * unitPaise });

test("units cap: only the batch's units get the discount", () => {
  const e = evaluateOffer(rule({ maxUnits: 22 }), { lines: [line(40)], gifts: {} });
  assert.ok(e?.kind === "discount");
  if (e?.kind !== "discount") return;
  assert.equal(e.units, 22);
  assert.equal(e.discountPaise, Math.floor((22 * 50000 * 20) / 100));
});

test("units cap: units already sold are taken off; sold out means no offer", () => {
  const e = evaluateOffer(rule({ maxUnits: 22, unitsUsed: 20 }), { lines: [line(5)], gifts: {} });
  assert.ok(e?.kind === "discount" && e.units === 2 && e.discountPaise === Math.floor((2 * 50000 * 20) / 100));
  assert.equal(evaluateOffer(rule({ maxUnits: 22, unitsUsed: 22 }), { lines: [line(5)], gifts: {} }), null);
  assert.equal(isLive(rule({ maxUnits: 22, unitsUsed: 22 }), new Date()), false);
});

test("no cap: every unit discounted, no units recorded", () => {
  const e = evaluateOffer(rule(), { lines: [line(40)], gifts: {} });
  assert.ok(e?.kind === "discount" && e.units === undefined && e.discountPaise === Math.floor((40 * 50000 * 20) / 100));
  assert.equal(unitsLeft(rule()), Infinity);
});
