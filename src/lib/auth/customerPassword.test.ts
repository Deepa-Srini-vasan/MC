import { test } from "node:test";
import assert from "node:assert/strict";
import { afterWrongPassword, customerPasswordProblem, MAX_WRONG_PASSWORDS, normaliseEmail } from "@/lib/auth/customerPasswordRules";

test("emails are trimmed, lower-cased and checked", () => {
  assert.equal(normaliseEmail("  Priya@Example.COM "), "priya@example.com");
  assert.equal(normaliseEmail("no-at-sign"), null);
  assert.equal(normaliseEmail("a@b"), null);
  assert.equal(normaliseEmail("a b@c.in"), null);
});

test("password strength", () => {
  assert.equal(customerPasswordProblem("abc12"), "password_short");
  assert.equal(customerPasswordProblem("abcdefghij"), "password_weak");
  assert.equal(customerPasswordProblem("1234567890"), "password_weak");
  assert.equal(customerPasswordProblem("password123"), "password_weak");
  assert.equal(customerPasswordProblem("ragi2026mix"), null);
});

test("account locks after too many wrong passwords", () => {
  const now = new Date("2026-12-14T10:00:00Z");
  assert.deepEqual(afterWrongPassword(0, now), { failedLogins: 1, lockedUntil: null });
  const locked = afterWrongPassword(MAX_WRONG_PASSWORDS - 1, now);
  assert.equal(locked.failedLogins, 0);
  assert.equal(+locked.lockedUntil! - +now, 15 * 60_000);
});
