import { test } from "node:test";
import assert from "node:assert/strict";
import { initialPayment, latePayment } from "@/lib/orders/paymentRules";
import { sellableLines } from "@/components/sellableLines";

test("an online order with nothing to pay is confirmed, not left waiting for a payment", () => {
  assert.deepEqual(initialPayment("ONLINE", { totalPaise: 0, partialCod: false }), { status: "CONFIRMED", paymentStatus: "PAID" });
  assert.deepEqual(initialPayment("ONLINE", { totalPaise: 100, partialCod: false }), { status: "PENDING_PAYMENT", paymentStatus: "PENDING" });
  assert.deepEqual(initialPayment("COD", { totalPaise: 50000, partialCod: false }), { status: "COD_CONFIRM", paymentStatus: "COD_DUE" });
  assert.deepEqual(initialPayment("COD", { totalPaise: 50000, partialCod: true }), { status: "PENDING_PAYMENT", paymentStatus: "ADVANCE_DUE" });
});

test("money that arrives after an unpaid order was cancelled is marked to refund", () => {
  const o = { status: "CANCELLED", paymentMethod: "ONLINE", paymentStatus: "FAILED", codAdvancePaise: 0, codAdvancePaid: false };
  assert.deepEqual(latePayment(o, "pay_1"), { paymentStatus: "REFUND_PENDING", paymentRef: "pay_1" });
  const cod = { ...o, paymentMethod: "COD", codAdvancePaise: 9900 };
  assert.deepEqual(latePayment(cod, "pay_2"), { paymentStatus: "REFUND_PENDING", codAdvancePaid: true, codAdvanceRef: "pay_2", amountPaidPaise: { increment: 9900 } });
  // Already recorded, plain COD, or still open: nothing late about it.
  assert.equal(latePayment({ ...cod, codAdvancePaid: true, paymentStatus: "REFUND_PENDING" }, "pay_2"), null);
  assert.equal(latePayment({ ...cod, codAdvancePaise: 0 }, "x"), null);
  assert.equal(latePayment({ ...o, status: "PENDING_PAYMENT", paymentStatus: "PENDING" }, "x"), null);
});

test("Update my cart keeps what can be sold, and keeps boxes together", () => {
  assert.deepEqual(sellableLines([
    { variantId: "a", qty: 2 },
    { variantId: "b", qty: 0 },
    { variantId: "a", qty: 1, bundleId: "box1", bundleKey: "k1" },
  ]), [{ variantId: "a", qty: 2 }, { variantId: "a", qty: 1, bundleId: "box1", bundleKey: "k1" }]);
});
