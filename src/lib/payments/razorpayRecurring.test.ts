import { test } from "node:test";
import assert from "node:assert/strict";
import { mandateOrderBody, recurringPaymentBody, mandateMaxPaise } from "@/lib/payments/razorpayRecurring";

test("autopay: mandate order asks for a UPI mandate with a sensible cap", () => {
  const b = mandateOrderBody(60000, "NFZ-1", "cust_1", new Date("2026-12-14T00:00:00Z"));
  assert.equal(b.method, "upi");
  assert.equal(b.customer_id, "cust_1");
  assert.equal(b.token.frequency, "as_presented");
  assert.equal(b.token.max_amount, 500000);
  assert.equal(mandateMaxPaise(900000), 1500000);
  assert.ok(b.token.expire_at > Date.parse("2031-01-01") / 1000);
});

test("autopay: renewal charge uses the saved token", () => {
  const b = recurringPaymentBody({ amountPaise: 59900, orderId: "order_9", customerId: "cust_1", token: "token_5", email: null, phone: "9123450099", number: "NFZ-2" });
  assert.equal(b.contact, "+919123450099");
  assert.equal(b.token, "token_5");
  assert.equal(b.recurring, "1");
  assert.equal(b.email, "void@razorpay.com");
});
