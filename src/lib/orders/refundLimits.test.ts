import { test } from "node:test";
import assert from "node:assert/strict";
import { refundLimitFor, refundLimitMessage } from "@/lib/orders/refundLimits";
import { ROLE_ACCESS, STAFF_ROLES } from "@/lib/auth/auth";

test("Support has a refund limit only when one is set", () => {
  assert.equal(refundLimitFor("SUPPORT", { supportRefundMaxPaise: 0 }), null);
  assert.equal(refundLimitFor("SUPPORT", { supportRefundMaxPaise: 50000 }), 50000);
  assert.equal(refundLimitFor("MANAGER", { supportRefundMaxPaise: 50000 }), null);
  assert.equal(refundLimitFor("ACCOUNTS", { supportRefundMaxPaise: 50000 }), null);
  assert.match(refundLimitMessage(50000, 20000), /up to ₹500 .*₹200 already refunded/);
});

test("Accounts role: money and reports, never products, stock or settings", () => {
  assert.ok(STAFF_ROLES.includes("ACCOUNTS"));
  for (const a of ["reports", "orders", "b2b"]) assert.ok(ROLE_ACCESS.ACCOUNTS.includes(a), a);
  for (const a of ["products", "inventory", "settings", "users", "coupons"]) assert.ok(!ROLE_ACCESS.ACCOUNTS.includes(a), a);
});
