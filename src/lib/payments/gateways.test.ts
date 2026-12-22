/**
 * Payment gateway rules (src/lib/payments/gatewayRules.ts). Run: npx tsx --test src/lib/payments/gateways.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { cashfreeOrderIdFor, cfAmount, cfPhone, gatewayOrder, paiseFromCf, shownGateways, successfulCfPayment, verifyCashfreeSignature, CF_ORDER_ID_RE } from "@/lib/payments/gatewayRules";

test("order of gateways follows the setting; only configured ones", () => {
  assert.deepEqual(gatewayOrder(["RAZORPAY", "CASHFREE"], 0), ["RAZORPAY", "CASHFREE"]);
  assert.deepEqual(gatewayOrder(["RAZORPAY", "CASHFREE"], 1), ["CASHFREE", "RAZORPAY"]);
  assert.deepEqual(gatewayOrder(["RAZORPAY"], 1), ["RAZORPAY"]);
  assert.deepEqual(gatewayOrder([], 0), []);
  assert.deepEqual(gatewayOrder(["CASHFREE", "RAZORPAY"], 9), ["RAZORPAY", "CASHFREE"]);
  assert.deepEqual(shownGateways(["CASHFREE", "RAZORPAY"], false), ["CASHFREE"]);
  assert.deepEqual(shownGateways(["CASHFREE", "RAZORPAY"], true), ["CASHFREE", "RAZORPAY"]);
});

test("amounts and ids", () => {
  assert.equal(cfAmount(123456), 1234.56);
  assert.equal(paiseFromCf("1234.56"), 123456);
  assert.equal(paiseFromCf(0.1 + 0.2), 30);
  const id = cashfreeOrderIdFor("NFZ-100001", "a1b2c3");
  assert.equal(id, "NFZ-100001-cfa1b2c3");
  assert.match(cashfreeOrderIdFor("NFZ-1"), CF_ORDER_ID_RE);
  assert.notEqual(cashfreeOrderIdFor("NFZ-1"), cashfreeOrderIdFor("NFZ-1"));
  assert.equal(cfPhone("+91 98765 43210"), "9876543210");
});

test("Cashfree webhook signature", () => {
  const secret = "test_secret";
  const body = '{"type":"PAYMENT_SUCCESS_WEBHOOK"}';
  const now = 1_800_000_000_000;
  const ts = String(now - 1000);
  const sig = crypto.createHmac("sha256", secret).update(ts + body).digest("base64");
  assert.equal(verifyCashfreeSignature(body, ts, sig, secret, now), true);
  assert.equal(verifyCashfreeSignature(body + " ", ts, sig, secret, now), false);
  assert.equal(verifyCashfreeSignature(body, ts, sig, "other", now), false);
  assert.equal(verifyCashfreeSignature(body, String(now - 20 * 60_000), crypto.createHmac("sha256", secret).update(String(now - 20 * 60_000) + body).digest("base64"), secret, now), false);
  assert.equal(verifyCashfreeSignature(body, ts, sig, "", now), false);
});

test("only a successful payment for the exact amount counts", () => {
  const list = [
    { cf_payment_id: 1, payment_status: "FAILED", payment_amount: 500 },
    { cf_payment_id: 2, payment_status: "SUCCESS", payment_amount: 499 },
    { cf_payment_id: 3, payment_status: "SUCCESS", payment_amount: "500.00", payment_group: "upi" },
  ];
  assert.deepEqual(successfulCfPayment(list, 50000), { paymentId: "3", method: "upi" });
  assert.equal(successfulCfPayment(list.slice(0, 2), 50000), null);
});
