import { test } from "node:test";
import assert from "node:assert/strict";
import { codOtpNeeded } from "@/lib/orders/codOtp";

test("cod otp: only above the limit, and not for the account's own number", () => {
  assert.equal(codOtpNeeded(300000, 0, "9000000002", "9000000001"), false);
  assert.equal(codOtpNeeded(299999, 300000, "9000000002", "9000000001"), false);
  assert.equal(codOtpNeeded(300000, 300000, "9000000002", "9000000001"), true);
  assert.equal(codOtpNeeded(500000, 300000, "9000000001", "9000000001"), false);
});
