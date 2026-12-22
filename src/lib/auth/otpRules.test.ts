import { test } from "node:test";
import assert from "node:assert/strict";
import { OTP, changePurpose, checkEmail, checkName, cleanPhoneInput, isOtpChannel, maskPhone, mmss, resendWait, safeNext } from "@/lib/auth/otpRules";

test("safeNext keeps paths on this site and refuses ways off it", () => {
  assert.equal(safeNext("/checkout"), "/checkout");
  assert.equal(safeNext("/p/ragi-noodles?x=1#top"), "/p/ragi-noodles?x=1#top");
  for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "evil.com", "javascript:alert(1)", "/\u0000x", "", null, undefined, 42, "/".padEnd(301, "a")]) {
    assert.equal(safeNext(bad), "/account", String(bad));
  }
  // No loop back to the login page or into the API.
  assert.equal(safeNext("/login?next=/x"), "/account");
  assert.equal(safeNext("/api/auth/logout"), "/account");
  assert.equal(safeNext("//x", "/"), "/");
});

test("cleanPhoneInput accepts typed and pasted numbers", () => {
  assert.equal(cleanPhoneInput("98765 43210"), "9876543210");
  assert.equal(cleanPhoneInput("+91 98765-43210"), "9876543210");
  assert.equal(cleanPhoneInput("09876543210"), "9876543210");
  assert.equal(cleanPhoneInput("919876543210"), "9876543210");
  assert.equal(cleanPhoneInput("98765"), "98765");
  // A number starting with 91 is left alone while it is being typed.
  assert.equal(cleanPhoneInput("9198"), "9198");
});

test("maskPhone shows only the first and last two digits", () => {
  assert.equal(maskPhone("9876543210"), "98••••••10");
  assert.equal(maskPhone("123"), "123");
});

test("resendWait counts down the resend cooldown", () => {
  const now = new Date("2026-12-07T10:00:30Z");
  assert.equal(resendWait(null, now), 0);
  assert.equal(resendWait(new Date("2026-12-07T10:00:20Z"), now), OTP.resendAfterS - 10);
  assert.equal(resendWait(new Date("2026-12-07T10:00:00Z"), now), 0);
  assert.equal(resendWait(new Date("2026-12-07T09:00:00Z"), now), 0);
});

test("mmss formats seconds", () => {
  assert.equal(mmss(0), "0:00");
  assert.equal(mmss(9), "0:09");
  assert.equal(mmss(75), "1:15");
  assert.equal(mmss(-5), "0:00");
});

test("checkName and checkEmail", () => {
  assert.equal(checkName("  Priya   Raman "), "Priya Raman");
  assert.equal(checkName("P"), null);
  assert.equal(checkName("<script>"), null);
  assert.equal(checkName("x".repeat(81)), null);
  assert.equal(checkEmail(""), null);
  assert.equal(checkEmail(" Priya@Example.in "), "priya@example.in");
  assert.equal(checkEmail("priya@example"), false);
  assert.equal(checkEmail("not an email"), false);
});

test("channels and purposes", () => {
  assert.ok(isOtpChannel("SMS") && isOtpChannel("WHATSAPP"));
  assert.ok(!isOtpChannel("EMAIL") && !isOtpChannel(undefined));
  assert.equal(changePurpose("u1"), "change:u1");
});
