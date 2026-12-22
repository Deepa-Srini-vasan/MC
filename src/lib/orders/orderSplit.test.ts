import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeMoney, mergeProblem, movedLinePaise, movedNet, splitMoney, splitPickProblem, splitProblem, type OrderForRules } from "@/lib/orders/orderSplitRules";

const o = (x: Partial<OrderForRules> = {}): OrderForRules => ({
  number: "NFZ-1", userId: "u1", status: "CONFIRMED", channel: "RETAIL", paymentMethod: "COD", paymentStatus: "COD_DUE", deliveryMode: "COURIER",
  awb: null, shipmentId: null, codAdvancePaise: 0, refundedPaise: 0, giftWrap: false, totalPaise: 50000, amountPaidPaise: 0,
  shipName: "Priya", shipPhone: "9876543210", shipLine1: "12 Gandhi Rd", shipLine2: null, shipCity: "Salem", shipState: "Tamil Nadu", shipPincode: "636001",
  returns: 0, creditNotes: 0, affiliate: false, ...x,
});

test("who can be split", () => {
  assert.equal(splitProblem(o()), null);
  assert.equal(splitProblem(o({ paymentMethod: "ONLINE", paymentStatus: "PAID", amountPaidPaise: 50000 })), null);
  assert.match(splitProblem(o({ status: "PACKED" }))!, /confirmed/);
  assert.match(splitProblem(o({ awb: "X1" }))!, /shipment/);
  assert.equal(splitProblem(o({ channel: "B2B", paymentMethod: "CREDIT", paymentStatus: "CREDIT_DUE" })), null);
  assert.equal(splitProblem(o({ channel: "B2B", paymentMethod: "BANK_TRANSFER", paymentStatus: "PAID", amountPaidPaise: 50000 })), null);
  assert.match(splitProblem(o({ channel: "B2B", paymentMethod: "CREDIT", paymentStatus: "CREDIT_DUE", amountPaidPaise: 1000 }))!, /part payments/);
  assert.match(splitProblem(o({ channel: "B2B", paymentMethod: "ADVANCE", paymentStatus: "ADVANCE_PAID", amountPaidPaise: 15000, advancePaise: 15000 }))!, /part payments/);
  assert.match(mergeProblem([o({ channel: "B2B" }), o({ number: "NFZ-2", channel: "B2B" })])!, /business/);
  assert.match(splitProblem(o({ paymentMethod: "ONLINE", paymentStatus: "PENDING" }))!, /fully paid/);
  assert.match(splitProblem(o({ codAdvancePaise: 100 }))!, /advance/);
  assert.match(splitProblem(o({ returns: 1 }))!, /refunds/);
});

test("who can be merged", () => {
  assert.equal(mergeProblem([o({ status: "COD_CONFIRM" }), o({ number: "NFZ-2", status: "COD_CONFIRM" })]), null);
  assert.match(mergeProblem([o(), o({ number: "NFZ-2", status: "COD_CONFIRM" })])!, /same status/);
  assert.equal(mergeProblem([o(), o({ number: "NFZ-2", shipLine1: " 12 gandhi rd " })]), null);
  assert.match(mergeProblem([o()])!, /at least two/);
  assert.match(mergeProblem([o(), o({ number: "NFZ-2", userId: "u2" })])!, /same customer/);
  assert.match(mergeProblem([o(), o({ number: "NFZ-2", shipPincode: "636002" })])!, /different address/);
  assert.match(mergeProblem([o(), o({ number: "NFZ-2", paymentMethod: "ONLINE", paymentStatus: "PAID" })])!, /Paid orders/);
  assert.match(mergeProblem([o(), o({ number: "NFZ-2", giftWrap: true })])!, /gift/);
  assert.match(mergeProblem([o(), o({ number: "NFZ-2", affiliate: true })])!, /commission/);
});

test("picks", () => {
  const p = (x: object) => ({ itemId: "a", qty: 3, moveQty: 0, unitPaise: 10000, linePaise: 30000, isFreeGift: false, bundleKey: null, ...x });
  assert.equal(splitPickProblem([p({ moveQty: 1 }), p({ itemId: "b" })]), null);
  assert.equal(splitPickProblem([p({ moveQty: 2 })]), null);
  assert.match(splitPickProblem([p({})])!, /at least one/);
  assert.match(splitPickProblem([p({ moveQty: 3 })])!, /Leave at least one/);
  assert.match(splitPickProblem([p({ moveQty: 4 }), p({ itemId: "b" })])!, /whole numbers/);
  assert.match(splitPickProblem([p({ moveQty: 1, isFreeGift: true }), p({ itemId: "b" })])!, /Free gifts/);
  assert.match(splitPickProblem([p({ moveQty: 1, bundleKey: "k" }), p({ itemId: "b" })])!, /box/);
  assert.equal(movedLinePaise({ qty: 3, moveQty: 3, unitPaise: 3333, linePaise: 10000 }), 10000);
  assert.equal(movedLinePaise({ qty: 3, moveQty: 1, unitPaise: 3333, linePaise: 10000 }), 3333);
  assert.equal(movedNet(9000, 10000, 3333), 3000);
});

test("split money adds up", () => {
  // ₹500 order: ₹400 items after discounts + ₹60 shipping + ₹40 COD fee; move items worth ₹150 (₹135 after discount).
  const cod = splitMoney({ totalPaise: 50000, amountPaidPaise: 0, walletPaise: 0, paid: false }, { subtotal: 15000, net: 13500 });
  assert.deepEqual(cod.child, { subtotalPaise: 15000, discountPaise: 1500, totalPaise: 13500, amountPaidPaise: 0, walletPaise: 0 });
  assert.equal(cod.parent.totalPaise + cod.child.totalPaise, 50000);
  const paid = splitMoney({ totalPaise: 50000, amountPaidPaise: 50000, walletPaise: 10000, paid: true }, { subtotal: 15000, net: 13500 });
  assert.equal(paid.child.amountPaidPaise, 13500);
  assert.equal(paid.parent.amountPaidPaise, 36500);
  assert.equal(paid.child.walletPaise, 2700);
  assert.equal(paid.parent.walletPaise + paid.child.walletPaise, 10000);
  const codWallet = splitMoney({ totalPaise: 50000, amountPaidPaise: 5000, walletPaise: 5000, paid: false }, { subtotal: 15000, net: 13500 });
  assert.equal(codWallet.child.amountPaidPaise + codWallet.parent.amountPaidPaise, 5000);
});

test("merge money", () => {
  const m = (x: object) => ({ subtotalPaise: 30000, discountPaise: 1000, shippingPaise: 6000, codFeePaise: 4000, totalPaise: 39000, amountPaidPaise: 0, walletPaise: 0, pointsRedeemed: 0, pointsValuePaise: 0, offerDiscountPaise: 0, ...x });
  const keep = mergeMoney([m({}), m({ shippingPaise: 5000, totalPaise: 38000 })], false);
  assert.equal(keep.totalPaise, 77000);
  assert.equal(keep.waivedPaise, 0);
  const waive = mergeMoney([m({}), m({ shippingPaise: 5000, totalPaise: 38000 })], true);
  assert.equal(waive.shippingPaise, 6000);
  assert.equal(waive.codFeePaise, 4000);
  assert.equal(waive.waivedPaise, 9000);
  assert.equal(waive.totalPaise, 68000);
});
