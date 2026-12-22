/**
 * Customer sign-in codes: pure rules shared by the login form, the API routes and tests
 * (no database here, so client components can import it). The database side is src/lib/auth/otp.ts.
 */

export const OTP = {
  length: 6,
  /** A code works for this long. */
  ttlMs: 5 * 60_000,
  /** Wait this long before asking for another code. */
  resendAfterS: 30,
  /** At most this many codes per number in `windowMs`. */
  maxSends: 3,
  windowMs: 10 * 60_000,
  /** Wrong tries allowed on one code. */
  maxWrong: 5,
} as const;

export const OTP_CHANNELS = ["SMS", "WHATSAPP"] as const;
export type OtpChannel = (typeof OTP_CHANNELS)[number];
export const isOtpChannel = (v: unknown): v is OtpChannel => v === "SMS" || v === "WHATSAPP";

/** Code purpose for confirming a new mobile number on an account. */
export const changePurpose = (userId: string) => `change:${userId}`;

/**
 * Where to go after signing in. Only paths on this site: "//evil.com", "/\evil.com", full addresses and
 * control characters fall back (they would send the visitor to another site).
 */
export function safeNext(next: unknown, fallback = "/account"): string {
  if (typeof next !== "string" || next.length > 300) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\") || /[\u0000-\u001f\u007f]/.test(next)) return fallback;
  if (next === "/login" || next.startsWith("/login?") || next.startsWith("/api/")) return fallback;
  return next;
}

/** What the visitor typed or pasted ("+91 98765 43210", "098765…") as up to 10 digits. */
export function cleanPhoneInput(raw: string): string {
  const d = raw.replace(/\D/g, "");
  return (d.length > 10 ? d.replace(/^(91|0)(?=\d{10}$)/, "") : d).slice(0, 10);
}

/** +91 98••••••10: enough for the owner to recognise, not enough to read off a screen. */
export const maskPhone = (p: string) => (p.length === 10 ? `${p.slice(0, 2)}••••••${p.slice(-2)}` : p);

/** Seconds left before another code may be sent, given when the last one went out. */
export function resendWait(lastSentAt: Date | null | undefined, now = new Date()): number {
  if (!lastSentAt) return 0;
  return Math.max(0, Math.ceil((lastSentAt.getTime() + OTP.resendAfterS * 1000 - now.getTime()) / 1000));
}

/** 75 → "1:15" */
export const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

/** Names and emails given at sign-up (same limits as the profile page). */
export function checkName(raw: unknown): string | null {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  return name.length >= 2 && name.length <= 80 && !/[<>{}\u0000-\u001f]/.test(name) ? name : null;
}
export function checkEmail(raw: unknown): string | null | false {
  const email = String(raw ?? "").trim();
  if (!email) return null;
  return email.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email.toLowerCase() : false;
}
