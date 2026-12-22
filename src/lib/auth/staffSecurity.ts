import { STAFF_2FA_COOKIE } from "@/lib/core/cookieList";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { db } from "@/lib/core/db";
import { decryptSecret } from "@/lib/core/crypto";
import { normaliseRecoveryCode, verifyTotp } from "@/lib/auth/totp";
import { hit } from "@/lib/core/rateLimit";

/** Staff sign-in security helpers: two-step codes, sessions, attempt log, rate limits. */

// ---------- Request details ----------
export { clientIp } from "@/lib/core/rateLimit";
export const userAgentOf = (headers: Headers) => (headers.get("user-agent") ?? "").slice(0, 300) || null;

// ---------- Rate limit (shared in-memory sliding window, per server process) ----------
/** Counts one attempt for `key`; returns false once more than `max` happen inside `windowMs`. */
export function rateLimit(key: string, max = 20, windowMs = 15 * 60_000) {
  return hit(`staff:${key}`, max, windowMs) === 0;
}

// ---------- Attempt log ----------
export type AttemptReason = "BAD_PASSWORD" | "LOCKED" | "INACTIVE" | "BAD_CODE" | "PASSWORD_OK" | "OK";
export async function recordAttempt(a: { phone: string; userId?: string | null; ok: boolean; reason: AttemptReason; ip: string; userAgent: string | null }) {
  try {
    await db.staffLoginAttempt.create({ data: { phone: a.phone.slice(0, 20), userId: a.userId ?? null, ok: a.ok, reason: a.reason, ip: a.ip, userAgent: a.userAgent } });
  } catch (e) {
    console.error("login attempt log failed", e);
  }
}

// ---------- Lockout (shared by the password and code steps) ----------
export const MAX_FAILS = 5;
export const LOCK_MINUTES = 15;
/** Adds one failure; returns true if the account is now locked. */
export async function addFailure(user: { id: string; failedLogins?: number }) {
  // Counted in the database (atomic), so many wrong tries sent at the same moment can't slip past the limit.
  const u = await db.user.update({ where: { id: user.id }, data: { failedLogins: { increment: 1 } }, select: { failedLogins: true } });
  if (u.failedLogins < MAX_FAILS) return false;
  await db.user.updateMany({
    where: { id: user.id, failedLogins: { gte: MAX_FAILS } },
    data: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) },
  });
  return true;
}

// ---------- "Waiting for the code" cookie ----------
const PENDING = STAFF_2FA_COOKIE;
const key = () => new TextEncoder().encode(`${process.env.SESSION_SECRET ?? ""}:2fa-pending`);

export async function setPending2fa(userId: string) {
  const token = await new SignJWT({ uid: userId, p: "2fa" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("5m").sign(key());
  (await cookies()).set(PENDING, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 300 });
}
export async function readPending2fa(): Promise<string | null> {
  const token = (await cookies()).get(PENDING)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    return payload.p === "2fa" && typeof payload.uid === "string" ? payload.uid : null;
  } catch {
    return null;
  }
}
export async function clearPending2fa() {
  (await cookies()).delete(PENDING);
}

// ---------- Code checks ----------
const lastStepKey = (userId: string) => `totp.lastStep.${userId}`;

/**
 * Checks an authenticator-app code for a user with a stored (encrypted) secret.
 * A code is accepted once only: the last accepted time step is kept per user.
 */
export async function checkTotpForUser(user: { id: string; totpSecret: string | null }, code: string) {
  if (!user.totpSecret) return false;
  let secret: string;
  try {
    secret = decryptSecret(user.totpSecret);
  } catch {
    console.error("[security] could not decrypt a two-step secret (check TOTP_ENC_KEY)");
    return false;
  }
  const row = await db.setting.findUnique({ where: { key: lastStepKey(user.id) } });
  const step = verifyTotp(secret, code, { lastStep: row ? Number(row.value) : null });
  if (step === null) return false;
  // Record the step only if nobody else used a code for this user meanwhile.
  if (row) {
    const r = await db.setting.updateMany({ where: { key: row.key, value: row.value }, data: { value: String(step) } });
    return r.count === 1;
  }
  try {
    await db.setting.create({ data: { key: lastStepKey(user.id), value: String(step) } });
    return true;
  } catch {
    return false;
  }
}
export async function forgetTotpStep(userId: string) {
  await db.setting.deleteMany({ where: { key: lastStepKey(userId) } });
}

/** Checks and uses up a recovery code. Returns true if it matched an unused code. */
export async function spendRecoveryCode(user: { id: string; totpRecoveryCodes: string | null }, input: string) {
  const code = normaliseRecoveryCode(input);
  if (!code || !user.totpRecoveryCodes) return false;
  let hashes: string[];
  try {
    hashes = JSON.parse(user.totpRecoveryCodes);
  } catch {
    return false;
  }
  let idx = -1;
  for (let i = 0; i < hashes.length; i++) if ((await bcrypt.compare(code, hashes[i])) && idx < 0) idx = i;
  if (idx < 0) return false;
  const rest = hashes.filter((_, i) => i !== idx);
  // Optimistic check: two requests can't spend the same code.
  const r = await db.user.updateMany({ where: { id: user.id, totpRecoveryCodes: user.totpRecoveryCodes }, data: { totpRecoveryCodes: JSON.stringify(rest) } });
  return r.count === 1;
}

export async function hashRecoveryCodes(codes: string[]) {
  return JSON.stringify(await Promise.all(codes.map((c) => bcrypt.hash(c, 10))));
}
export function recoveryCodesLeft(json: string | null) {
  try {
    return json ? (JSON.parse(json) as string[]).length : 0;
  } catch {
    return 0;
  }
}

// ---------- Sessions ----------
export async function revokeAllSessions(userId: string, exceptId?: string) {
  await db.staffSession.updateMany({ where: { userId, revokedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) }, data: { revokedAt: new Date() } });
}

// ---------- Display helpers ----------
/** "Chrome on Mac", "Safari on iPhone", … from a user-agent string. */
export function describeDevice(ua: string | null | undefined) {
  if (!ua) return "Unknown device";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X|Macintosh/.test(ua) ? "Mac"
    : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : null;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\/|FxiOS/.test(ua) ? "Firefox"
    : /Chrome\/|CriOS/.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /curl|node|undici|python/i.test(ua) ? "Script" : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? "Unknown device";
}

/** 98•••••210 */
export function maskPhone(p: string) {
  return p.length >= 6 ? `${p.slice(0, 2)}${"•".repeat(Math.max(1, p.length - 5))}${p.slice(-3)}` : "•••";
}

export const METHOD_LABEL: Record<string, string> = {
  PASSWORD: "Password",
  "PASSWORD+TOTP": "Password + app code",
  "PASSWORD+RECOVERY": "Password + recovery code",
};
export const REASON_LABEL: Record<string, string> = {
  BAD_PASSWORD: "Wrong number or password",
  LOCKED: "Account locked",
  INACTIVE: "Account switched off",
  BAD_CODE: "Wrong two-step code",
  PASSWORD_OK: "Password correct, code asked",
  OK: "Signed in",
};
