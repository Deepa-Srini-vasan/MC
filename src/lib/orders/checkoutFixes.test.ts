import { test } from "node:test";
import assert from "node:assert/strict";
import { initialPayment } from "@/lib/orders/paymentRules";
import { sellableLines } from "@/components/sellableLines";

test("an online order with nothing to pay is confirmed, not left waiting for a payment", () => {
  assert.deepEqual(initialPayment("ONLINE", { totalPaise: 0, partialCod: false }), { status: "CONFIRMED", paymentStatus: "PAID" });
  assert.deepEqual(initialPayment("ONLINE", { totalPaise: 100, partialCod: false }), { status: "PENDING_PAYMENT", paymentStatus: "PENDING" });
  assert.deepEqual(initialPayment("COD", { totalPaise: 50000, partialCod: false }), { status: "COD_CONFIRM", paymentStatus: "COD_DUE" });
  assert.deepEqual(initialPayment("COD", { totalPaise: 50000, partialCod: true }), { status: "PENDING_PAYMENT", paymentStatus: "ADVANCE_DUE" });
});

test("Update my cart keeps what can be sold, and keeps boxes together", () => {
  assert.deepEqual(sellableLines([
    { variantId: "a", qty: 2 },
    { variantId: "b", qty: 0 },
    { variantId: "a", qty: 1, bundleId: "box1", bundleKey: "k1" },
  ]), [{ variantId: "a", qty: 2 }, { variantId: "a", qty: 1, bundleId: "box1", bundleKey: "k1" }]);
});
