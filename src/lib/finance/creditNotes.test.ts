/**
 * Credit note tax maths against the invoice maths (src/lib/finance/tax.ts).
 * Run: npx tsx --test src/lib/finance/creditNotes.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { orderTaxLines } from "@/lib/finance/tax";
import { apportion, computeCreditLines, financialYear, rupeesInWords, CreditNoteError, type CreditLine } from "@/lib/finance/creditNotes";

const item = (id: string, rate: number, qty: number, unit: number, extra: Record<string, unknown> = {}) => ({
  id, productName: `Product ${id}`, variantLabel: "500 g", sku: `SKU-${id}`, hsnCode: rate === 5 ? "1904" : rate === 12 ? "1905" : "1901",
  gstRatePct: rate, qty, linePaise: qty * unit, variantId: `v-${id}`, ...extra,
});

/** Multi-rate order with an offer on one pack, a coupon, points, shipping + COD fee and gift wrap. */
function sampleOrder(shipState = "Tamil Nadu") {
  const items = [item("a", 5, 3, 24900), item("b", 12, 2, 18950), item("c", 18, 1, 33333), item("g", 5, 1, 0, { isFreeGift: true })];
  const subtotal = items.reduce((s, i) => s + i.linePaise, 0);
  return {
    shipState,
    subtotalPaise: subtotal,
    discountPaise: 5000 + 7777, // offer 50 + coupon 77.77
    offerDiscountPaise: 5000,
    offersApplied: JSON.stringify([{ id: "o1", name: "Offer", discountPaise: 5000, lines: { "v-a": 5000 } }]),
    pointsValuePaise: 5000,
    shippingPaise: 6000,
    codFeePaise: 4900,
    giftWrapPaise: 3000,
    items,
  };
}

const sumBy = (ls: CreditLine[], key: string) => {
  const m = new Map<string, { gross: number; tax: number; cgst: number; sgst: number; igst: number; qty: number; taxable: number }>();
  for (const l of ls.filter((x) => x.key === key)) {
    const g = m.get(key) ?? { gross: 0, tax: 0, cgst: 0, sgst: 0, igst: 0, qty: 0, taxable: 0 };
    g.gross += l.grossPaise; g.tax += l.taxPaise; g.cgst += l.cgstPaise; g.sgst += l.sgstPaise; g.igst += l.igstPaise; g.qty += l.qty; g.taxable += l.taxablePaise;
    m.set(key, g);
  }
  return m.get(key) ?? { gross: 0, tax: 0, cgst: 0, sgst: 0, igst: 0, qty: 0, taxable: 0 };
};

function assertMirrors(inv: ReturnType<typeof orderTaxLines>, all: CreditLine[]) {
  for (const l of inv.lines) {
    const c = sumBy(all, l.key);
    assert.equal(c.gross, l.gross, `gross ${l.key}`);
    assert.equal(c.tax, l.tax, `tax ${l.key}`);
    assert.equal(c.taxable, l.taxable, `taxable ${l.key}`);
    assert.equal(c.cgst, l.cgst, `cgst ${l.key}`);
    assert.equal(c.sgst, l.sgst, `sgst ${l.key}`);
    assert.equal(c.igst, l.igst, `igst ${l.key}`);
    if (l.gross > 0) assert.equal(c.qty, l.qty, `qty ${l.key}`);
  }
  for (const l of all) assert.equal(l.taxablePaise + l.taxPaise, l.grossPaise);
}

test("a full credit note mirrors the invoice to the paisa (intra-state, multi-rate, offer, coupon, points, shipping, gift wrap)", () => {
  const inv = orderTaxLines(sampleOrder(), 18);
  const cn = computeCreditLines(inv, [], {});
  assert.equal(cn.totalPaise, inv.totals.gross);
  assert.equal(cn.taxPaise, inv.totals.tax);
  assertMirrors(inv, cn.lines);
  assert.ok(!cn.lines.some((l) => l.key === "g"), "free gift (₹0) line is not credited");
});

test("inter-state: IGST only, mirrors the invoice", () => {
  const inv = orderTaxLines(sampleOrder("Karnataka"), 18);
  const cn = computeCreditLines(inv, [], {});
  assert.ok(cn.lines.every((l) => l.cgstPaise === 0 && l.sgstPaise === 0 && l.igstPaise === l.taxPaise));
  assertMirrors(inv, cn.lines);
});

test("partial returns unit by unit, then the rest, add up to the invoice exactly", () => {
  const inv = orderTaxLines(sampleOrder(), 18);
  const prev: CreditLine[] = [];
  for (const step of [{ key: "a", qty: 1 }, { key: "b", qty: 1 }, { key: "a", qty: 1 }]) {
    const cn = computeCreditLines(inv, prev, { items: [step] });
    assert.equal(cn.lines.length, 1);
    assert.equal(cn.lines[0].qty, 1);
    prev.push(...cn.lines);
  }
  // One unit of a (of 3) ≈ a third of the line.
  const a = inv.lines.find((l) => l.key === "a")!;
  assert.equal(prev[0].grossPaise, Math.round(a.gross / 3));
  const rest = computeCreditLines(inv, prev, { items: [{ key: "a", qty: 1 }, { key: "b", qty: 1 }, { key: "c", qty: 1 }], includeShipping: true });
  prev.push(...rest.lines);
  assertMirrors(inv, prev);
  assert.throws(() => computeCreditLines(inv, prev, { items: [{ key: "a", qty: 1 }] }), CreditNoteError);
  assert.equal(computeCreditLines(inv, prev, {}).totalPaise, 0, "nothing left");
});

test("amount-only refunds are spread over the lines in proportion and never exceed what's left", () => {
  const inv = orderTaxLines(sampleOrder(), 18);
  const cn1 = computeCreditLines(inv, [], { amountPaise: 12345 });
  assert.equal(cn1.totalPaise, 12345);
  assert.ok(cn1.lines.length >= 4, "spread across goods and charges");
  for (const l of cn1.lines) assert.ok(l.qty === 0, "value-only credit takes back no units");
  const cn2 = computeCreditLines(inv, cn1.lines, { amountPaise: 20000, includeShipping: false });
  assert.ok(!cn2.lines.some((l) => l.key === "shipping" || l.key === "giftwrap"));
  const prev = [...cn1.lines, ...cn2.lines];
  const left = computeCreditLines(inv, prev, {}).totalPaise;
  assert.equal(left, inv.totals.gross - 12345 - 20000);
  assert.throws(() => computeCreditLines(inv, prev, { amountPaise: left + 1 }), CreditNoteError);
  const capped = computeCreditLines(inv, prev, { amountPaise: left + 500, capToRemaining: true });
  assert.equal(capped.totalPaise, left);
  assertMirrors(inv, [...prev, ...capped.lines]);
});

test("items with a smaller refund amount are scaled down to that amount", () => {
  const inv = orderTaxLines(sampleOrder(), 18);
  const full = computeCreditLines(inv, [], { items: [{ key: "a", qty: 2 }, { key: "c", qty: 1 }] });
  const scaled = computeCreditLines(inv, [], { items: [{ key: "a", qty: 2 }, { key: "c", qty: 1 }], amountPaise: full.totalPaise - 6000 });
  assert.equal(scaled.totalPaise, full.totalPaise - 6000);
  assert.deepEqual(scaled.lines.map((l) => l.key).sort(), ["a", "c"]);
  assert.throws(() => computeCreditLines(inv, [], { items: [{ key: "a", qty: 1 }], amountPaise: full.totalPaise }), CreditNoteError);
});

test("a refund above the items' share spreads the excess over the rest of the invoice", () => {
  const inv = orderTaxLines(sampleOrder(), 18);
  const items = computeCreditLines(inv, [], { items: [{ key: "a", qty: 1 }] });
  const cn = computeCreditLines(inv, [], { items: [{ key: "a", qty: 1 }], amountPaise: items.totalPaise + 2500, spreadExcess: true });
  assert.equal(cn.totalPaise, items.totalPaise + 2500);
  assert.equal(cn.lines.find((l) => l.key === "a")!.qty, 1);
  const rest = computeCreditLines(inv, cn.lines, {});
  assertMirrors(inv, [...cn.lines, ...rest.lines]);
});

test("apportion splits exactly", () => {
  const p = apportion(1000, [1, 1, 1]);
  assert.equal(p.reduce((s, x) => s + x, 0), 1000);
  assert.deepEqual(apportion(5, [0, 10, 0]), [0, 5, 0]);
});

test("financial year runs April to March in Indian time", () => {
  assert.equal(financialYear(new Date("2026-12-02T10:00:00Z")), "2026-27");
  assert.equal(financialYear(new Date("2027-03-31T18:00:00Z")), "2026-27"); // 23:30 IST, 31 Mar
  assert.equal(financialYear(new Date("2027-03-31T19:00:00Z")), "2027-28"); // 00:30 IST, 1 Apr
});

test("amount in words (Indian numbering)", () => {
  assert.equal(rupeesInWords(123456), "Rupees One Thousand Two Hundred Thirty Four and Fifty Six Paise Only");
  assert.equal(rupeesInWords(1234567800), "Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only");
  assert.equal(rupeesInWords(10000), "Rupees One Hundred Only");
});
