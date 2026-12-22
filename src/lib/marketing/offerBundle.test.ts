import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateOffer, badgeText, type OfferRule } from "@/lib/marketing/offers";
import { describeOffer } from "@/lib/marketing/offerText";

const rule = (x: Partial<OfferRule> = {}): OfferRule => ({
  id: "o1", name: "3 for 299", label: "Any 3 noodles for ₹299", type: "BUNDLE_PRICE", value: 29900, maxDiscountPaise: null, minCartPaise: 0,
  appliesTo: "CATEGORY", targetIds: "noodles", buyQty: 3, getQty: 0, giftVariantId: null, stackWithCoupon: true, firstOrderOnly: false,
  tiers: "", priority: 0, usageLimit: null, usedCount: 0, startsAt: null, endsAt: null, isActive: true, ...x,
});
const line = (variantId: string, qty: number, unitPaise: number, categoryId = "noodles") => ({ variantId, productId: variantId, categoryId, qty, unitPaise, linePaise: qty * unitPaise });

test("N for ₹X: one set, mixed packs, saving shared by price", () => {
  const e = evaluateOffer(rule(), { lines: [line("a", 2, 11900), line("b", 1, 12900)], gifts: {} });
  assert.equal(e?.kind, "discount");
  if (e?.kind !== "discount") return;
  assert.equal(e.discountPaise, 11900 * 2 + 12900 - 29900);
  assert.equal(Object.values(e.lines).reduce((s, v) => s + v, 0), e.discountPaise);
});

test("N for ₹X: repeats, leftovers pay full price, other categories ignored", () => {
  const e = evaluateOffer(rule(), { lines: [line("a", 7, 11900), line("x", 5, 50000, "snacks")], gifts: {} });
  assert.ok(e?.kind === "discount" && e.discountPaise === 2 * (3 * 11900 - 29900));
});

test("N for ₹X: nudge below the set size, nothing when the set is dearer", () => {
  const n = evaluateOffer(rule(), { lines: [line("a", 2, 11900)], gifts: {} });
  assert.ok(n?.kind === "nudge" && n.nudge.needQty === 1);
  assert.equal(evaluateOffer(rule(), { lines: [line("a", 3, 9000)], gifts: {} }), null);
  assert.equal(badgeText(rule()), "Any 3 for ₹299");
  assert.match(describeOffer({ type: "BUNDLE_PRICE", buyQty: 3, value: 29900, appliesTo: "CATEGORY" }, { target: "Noodles" }), /Any 3 for ₹299 on Noodles/);
});
