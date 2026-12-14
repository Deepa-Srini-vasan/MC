/**
 * Customer email + password login (questionnaire 6.5: "both" mobile OTP and email + password).
 * Customers still sign up with their mobile number (orders need it); once logged in they can turn on email login
 * under Account → Profile → Sign-in & security. Forgot the password? Log in with the mobile code and set a new one.
 * Pure rules here (tested); routes: /api/auth/password (log in), /api/account/password (set / turn off).
 */
export const CUSTOMER_PASSWORD_MIN = 8;
export const MAX_WRONG_PASSWORDS = 5;
export const LOCK_MINUTES = 15;

/** Lower-cased, trimmed email, or null when it isn't one. */
export function normaliseEmail(input: string): string | null {
  const e = input.trim().toLowerCase();
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null;
}

/** Error code for a weak password, or null if it's fine. Codes match i18n api.* keys. */
export function customerPasswordProblem(pw: string): "password_short" | "password_weak" | null {
  if (pw.length < CUSTOMER_PASSWORD_MIN) return "password_short";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "password_weak";
  if (/^(.)\1+$/.test(pw) || /password|12345678|qwerty/i.test(pw)) return "password_weak";
  return null;
}

/** After a wrong password: the new count, and the lock end once the limit is reached. */
export function afterWrongPassword(failed: number, now: Date): { failedLogins: number; lockedUntil: Date | null } {
  const n = failed + 1;
  return n >= MAX_WRONG_PASSWORDS ? { failedLogins: 0, lockedUntil: new Date(+now + LOCK_MINUTES * 60_000) } : { failedLogins: n, lockedUntil: null };
}
