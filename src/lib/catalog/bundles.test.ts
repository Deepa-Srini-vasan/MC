/**
 * Build-your-own box maths: pricing, validation, apportionment, and GST agreeing between checkout
 * (quoteCart's per-line split) and the invoice (orderTaxLines).
 * Run: npx tsx --test src/lib/catalog/bundles.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { apportionByKey, evaluateBox, lineKey, priceBox, validateBox, describeBox, type BundleRule, type BoxLine } from "@/lib/catalog/bundleMath";
import { inclusiveTax, netLineAmounts } from "@/lib/catalog/pricing";
import { orderTaxLines } from "@/lib/finance/tax";

const bundle = (over: Partial<BundleRule> = {}): BundleRule => ({
  id: "b1", slug: "snack-box", name: "Snack box", pricing: "FIXED_PRICE", value: 49900, boxSize: 5,
  categoryIds: "cat-snacks", productIds: "p-extra", maxPerItem: 0, isActive: true, startsAt: null, endsAt: null, ...over,
});
const bl = (variantId: string, qty: number, unit: number, bundleKey = "bxKEY0001", categoryId = "cat-snacks", productId = `p-${variantId}`): BoxLine => ({
  key: lineKey(variantId, bundleKey), variantId, productId, categoryId, qty, linePaise: qty * unit,
});

test("priceBox: fixed price never negative and never above the sum", () => {
  assert.equal(priceBox(bundle(), 60000), 10100);
  assert.equal(priceBox(bundle(), 49900), 0);
  assert.equal(priceBox(bundle(), 30000), 0); // box price above the packs' prices: no discount, never a surcharge
  assert.equal(priceBox(bundle({ value: 0 }), 30000), 30000);
  assert.equal(priceBox(bundle({ value: -5 }), 30000), 30000);
  assert.equal(priceBox(bundle(), 0), 0);
});

test("priceBox: percent off rounds down and is capped at 90%", () => {
  assert.equal(priceBox(bundle({ pricing: "PERCENT_OFF", value: 15 }), 59999), 8999);
  assert.equal(priceBox(bundle({ pricing: "PERCENT_OFF", value: 150 }), 10000), 9000);
  assert.equal(priceBox(bundle({ pricing: "PERCENT_OFF", value: 0 }), 10000), 0);
});

test("apportionByKey: integer shares that add up exactly and respect each line", () => {
  for (const amount of [1, 7, 100, 9999, 10100, 33333]) {
    const lines = [{ key: "a", linePaise: 12900 }, { key: "b", linePaise: 9900 }, { key: "c", linePaise: 3333 }, { key: "d", linePaise: 1 }];
    const total = lines.reduce((s, l) => s + l.linePaise, 0);
    const r = apportionByKey(amount, lines);
    assert.equal(Object.values(r).reduce((s, v) => s + v, 0), Math.min(amount, total));
    for (const l of lines) assert.ok((r[l.key] ?? 0) <= l.linePaise);
    for (const v of Object.values(r)) assert.ok(Number.isInteger(v) && v > 0);
  }
  assert.deepEqual(apportionByKey(0, [{ key: "a", linePaise: 100 }]), {});
  assert.deepEqual(apportionByKey(500, [{ key: "a", linePaise: 100 }, { key: "b", linePaise: 100 }]), { a: 100, b: 100 });
  // Ties go to the earlier line, so the result is stable.
  assert.deepEqual(apportionByKey(1, [{ key: "a", linePaise: 100 }, { key: "b", linePaise: 100 }]), { a: 1 });
});

test("validateBox: size, eligibility, max per item, schedule", () => {
  const b = bundle({ maxPerItem: 2 });
  assert.deepEqual(validateBox(b, [bl("v1", 2, 9900), bl("v2", 2, 9900), bl("v3", 1, 9900)]), { ok: true });
  assert.deepEqual(validateBox(b, [bl("v1", 2, 9900), bl("v2", 1, 9900)]), { ok: false, reason: "short", need: 2 });
  assert.deepEqual(validateBox(b, [bl("v1", 2, 9900), bl("v2", 2, 9900), bl("v3", 2, 9900)]), { ok: false, reason: "over", need: 1 });
  assert.equal(validateBox(b, [bl("v1", 3, 9900), bl("v2", 2, 9900)]).ok, false);
  assert.deepEqual(validateBox(b, [bl("v1", 3, 9900), bl("v2", 2, 9900)]), { ok: false, reason: "maxPerItem" });
  // Eligible by product id even when the category isn't listed.
  assert.deepEqual(validateBox(b, [bl("v1", 2, 9900), bl("v2", 2, 9900), bl("extra", 1, 9900, "bxKEY0001", "cat-other", "p-extra")]), { ok: true });
  assert.deepEqual(validateBox(b, [bl("v1", 2, 9900), bl("v2", 2, 9900), bl("x", 1, 9900, "bxKEY0001", "cat-other", "p-x")]), { ok: false, reason: "ineligible" });
  const now = new Date("2026-12-02T10:00:00Z");
  assert.deepEqual(validateBox(bundle({ endsAt: new Date("2026-12-01T00:00:00Z") }), [bl("v1", 5, 9900)], now), { ok: false, reason: "ended" });
  assert.deepEqual(validateBox(bundle({ startsAt: new Date("2026-12-03T00:00:00Z") }), [bl("v1", 5, 9900)], now), { ok: false, reason: "ended" });
  assert.deepEqual(validateBox(bundle({ isActive: false }), [bl("v1", 5, 9900)], now), { ok: false, reason: "ended" });
});

test("evaluateBox: invalid box gets no discount; valid split adds up", () => {
  const short = evaluateBox(bundle(), [bl("v1", 2, 12900)]);
  assert.equal(short.complete, false);
  assert.equal(short.discountPaise, 0);
  assert.deepEqual(short.perLine, {});
  const ok = evaluateBox(bundle(), [bl("v1", 2, 12900), bl("v2", 2, 9900), bl("v3", 1, 14500)]);
  assert.equal(ok.complete, true);
  assert.equal(ok.sumPaise, 60100);
  assert.equal(ok.discountPaise, 60100 - 49900);
  assert.equal(Object.values(ok.perLine).reduce((s, v) => s + v, 0), ok.discountPaise);
});

test("describeBox", () => {
  assert.equal(describeBox(bundle()), "Pick any 5 for ₹499");
  assert.equal(describeBox(bundle({ pricing: "PERCENT_OFF", value: 15, boxSize: 6 })), "Any 6, 15% off");
});

test("GST: checkout split equals the invoice to the paisa (loose + same pack in two boxes, offer, coupon, points)", () => {
  // Cart: v1 loose ×2 (with an offer), v1 ×2 in box A, v2 ×3 in box A, v1 ×1 + v3 ×4 in box B.
  const lines = [
    { key: "v1", variantId: "v1", qty: 2, unit: 12900, rate: 5, bundleKey: null as string | null },
    { key: lineKey("v1", "bxBOXAAAAA"), variantId: "v1", qty: 2, unit: 12900, rate: 5, bundleKey: "bxBOXAAAAA" },
    { key: lineKey("v2", "bxBOXAAAAA"), variantId: "v2", qty: 3, unit: 9950, rate: 12, bundleKey: "bxBOXAAAAA" },
    { key: lineKey("v1", "bxBOXBBBBB"), variantId: "v1", qty: 1, unit: 12900, rate: 5, bundleKey: "bxBOXBBBBB" },
    { key: lineKey("v3", "bxBOXBBBBB"), variantId: "v3", qty: 4, unit: 7333, rate: 18, bundleKey: "bxBOXBBBBB" },
  ].map((l) => ({ ...l, linePaise: l.qty * l.unit }));
  const offer = { v1: 2580 };
  const boxA = evaluateBox(bundle(), lines.slice(1, 3).map((l) => ({ key: l.key, variantId: l.variantId, productId: `p-${l.variantId}`, categoryId: "cat-snacks", qty: l.qty, linePaise: l.linePaise })));
  const boxB = evaluateBox(bundle({ pricing: "PERCENT_OFF", value: 17 }), lines.slice(3).map((l) => ({ key: l.key, variantId: l.variantId, productId: `p-${l.variantId}`, categoryId: "cat-snacks", qty: l.qty, linePaise: l.linePaise })));
  assert.ok(boxA.complete && boxB.complete);
  const boxTotal = boxA.discountPaise + boxB.discountPaise;
  const coupon = 1234;
  const points = 5000;
  const subtotal = lines.reduce((s, l) => s + l.linePaise, 0);
  const discount = 2580 + boxTotal + coupon;

  // Checkout (as quoteCart): offers + boxes on their lines, the rest spread in proportion.
  const nets = netLineAmounts(lines.map((l) => ({ key: l.key, linePaise: l.linePaise })), { ...offer, ...boxA.perLine, ...boxB.perLine }, discount - 2580 - boxTotal + points);
  const checkoutTax = lines.reduce((s, l, i) => s + inclusiveTax(nets[i], l.rate), 0) + inclusiveTax(6000, 18);

  // Invoice (as createOrder stores it): offer + boxes in offerDiscountPaise / offersApplied.
  const order = {
    shipState: "Tamil Nadu", subtotalPaise: subtotal, discountPaise: discount, pointsValuePaise: points, shippingPaise: 6000, codFeePaise: 0,
    offerDiscountPaise: 2580 + boxTotal,
    offersApplied: JSON.stringify([
      { id: "o1", name: "Offer", label: "Offer", type: "PRODUCT_PERCENT", discountPaise: 2580, lines: offer },
      { id: "b1", name: "Snack box", label: "Snack box", type: "BOX", discountPaise: boxA.discountPaise, lines: boxA.perLine, bundleKey: "bxBOXAAAAA" },
      { id: "b1", name: "Snack box", label: "Snack box", type: "BOX", discountPaise: boxB.discountPaise, lines: boxB.perLine, bundleKey: "bxBOXBBBBB" },
    ]),
    items: lines.map((l, i) => ({
      id: `oi${i}`, productName: l.variantId, variantLabel: "100 g", sku: l.variantId, hsnCode: "1902", gstRatePct: l.rate, qty: l.qty,
      linePaise: l.linePaise, variantId: l.variantId, bundleKey: l.bundleKey,
    })),
  };
  const inv = orderTaxLines(order, 18);
  assert.equal(inv.totals.tax, checkoutTax);
  assert.equal(inv.totals.gross, subtotal - discount - points + 6000);
  inv.lines.slice(0, lines.length).forEach((r, i) => assert.equal(r.gross, nets[i]));
  assert.equal(inv.totals.cgst + inv.totals.sgst, inv.totals.tax);
  // Each box's lines carry exactly that box's saving.
  const grossA = inv.lines.slice(1, 3).reduce((s, r) => s + r.gross, 0);
  assert.ok(grossA < lines[1].linePaise + lines[2].linePaise - boxA.discountPaise + 1);
});
