/**
 * Duplicate order rules (src/lib/orders/duplicateOrders.ts).
 * Run: npx tsx --test src/lib/orders/duplicateOrders.test.ts   (no database needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { basketOverlap, findDuplicate, similarBaskets, type DupOrder } from "@/lib/orders/duplicateOrders";

const L = (variantId: string, qty: number, isFreeGift = false) => ({ variantId, qty, isFreeGift });
const T0 = new Date("2026-12-03T10:00:00Z");
const ago = (min: number) => new Date(T0.getTime() - min * 60_000);
const H2 = 2 * 3600_000;

const order = (over: Partial<DupOrder> = {}): DupOrder => ({
  id: "new", number: "NFZ-2", userId: "u1", shipPhone: "9876543210", shipPincode: "637211", status: "COD_CONFIRM", createdAt: T0,
  lines: [L("a", 2), L("b", 1)], ...over,
});

test("identical basket matches", () => {
  assert.equal(basketOverlap([L("a", 2), L("b", 1)], [L("b", 1), L("a", 2)]), 1);
});

test("quantities within ±1 still match, ±2 does not", () => {
  assert.ok(similarBaskets([L("a", 2), L("b", 1)], [L("a", 3), L("b", 2)]));
  assert.ok(!similarBaskets([L("a", 1)], [L("a", 3)]));
});

test("split lines of the same pack are added up; free gifts are ignored", () => {
  assert.ok(similarBaskets([L("a", 1), L("a", 1), L("g", 1, true)], [L("a", 2)]));
});

test("80% of lines: 4 of 5 matches, 3 of 5 does not", () => {
  const five = [L("a", 1), L("b", 1), L("c", 1), L("d", 1), L("e", 1)];
  assert.ok(similarBaskets(five, [L("a", 1), L("b", 1), L("c", 1), L("d", 1)]));
  assert.ok(!similarBaskets(five, [L("a", 1), L("b", 1), L("c", 1)]));
  assert.ok(!similarBaskets([L("a", 1), L("b", 1)], [L("a", 1)]), "one of two lines is only 50%");
});

test("empty baskets never match", () => {
  assert.ok(!similarBaskets([], []));
  assert.ok(!similarBaskets([L("g", 1, true)], [L("g", 1, true)]));
});

test("same customer within the window is flagged, most recent first", () => {
  const older = order({ id: "o1", number: "NFZ-1", createdAt: ago(90) });
  const newer = order({ id: "o3", number: "NFZ-3", createdAt: ago(5) });
  assert.equal(findDuplicate(order(), [older, newer], H2)?.number, "NFZ-3");
});

test("outside the window, cancelled, later or itself: not flagged", () => {
  assert.equal(findDuplicate(order(), [order({ id: "o1", createdAt: ago(121) })], H2), null);
  assert.equal(findDuplicate(order(), [order({ id: "o1", createdAt: ago(10), status: "CANCELLED" })], H2), null);
  assert.equal(findDuplicate(order(), [order({ id: "o1", createdAt: new Date(T0.getTime() + 60_000) })], H2), null);
  assert.equal(findDuplicate(order(), [order()], H2), null);
  assert.equal(findDuplicate(order(), [order({ id: "o1", createdAt: ago(10) })], 0), null, "window 0 = off");
});

test("other account with the same phone and pincode is flagged; same phone other pincode is not", () => {
  const twin = order({ id: "o1", userId: "u2", createdAt: ago(30) });
  assert.equal(findDuplicate(order(), [twin], H2)?.id, "o1");
  assert.equal(findDuplicate(order(), [{ ...twin, shipPincode: "600001" }], H2), null);
  assert.equal(findDuplicate(order(), [{ ...twin, shipPhone: "9000000000" }], H2), null);
});

test("near miss: same customer, different basket", () => {
  assert.equal(findDuplicate(order(), [order({ id: "o1", createdAt: ago(5), lines: [L("a", 2), L("c", 1)] })], H2), null);
});

test("an unpaid online attempt is not the original; a paid one or a bank-transfer order is", () => {
  const unpaid = order({ id: "o1", createdAt: ago(5), status: "PENDING_PAYMENT", paymentMethod: "ONLINE", paymentStatus: "PENDING" });
  assert.equal(findDuplicate(order(), [unpaid], H2), null);
  assert.equal(findDuplicate(order(), [{ ...unpaid, status: "PENDING_PAYMENT", paymentMethod: "COD", paymentStatus: "ADVANCE_DUE" }], H2), null);
  assert.equal(findDuplicate(order(), [{ ...unpaid, status: "CONFIRMED", paymentStatus: "PAID" }], H2)?.id, "o1");
  assert.equal(findDuplicate(order(), [{ ...unpaid, paymentMethod: "BANK_TRANSFER" }], H2)?.id, "o1");
});
