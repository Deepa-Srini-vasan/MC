import crypto from "node:crypto";
import { db } from "@/lib/core/db";
import { messagingMode } from "@/lib/messaging/notify";
import { OTP, resendWait } from "@/lib/auth/otpRules";

export * from "@/lib/auth/otpRules";

export const hashOtp = (phone: string, code: string) =>
  crypto.createHash("sha256").update(`${phone}:${code}:${process.env.SESSION_SECRET}`).digest("hex");

/** Codes by WhatsApp: when the WhatsApp provider is set up (always in development, where messages are only logged). */
export const whatsappOtpAvailable = () => process.env.NODE_ENV !== "production" || messagingMode().whatsapp !== "log-only";

type Fail = { ok: false; error: string; code: string; status: number; retryAfter?: number };

/**
 * Makes a new code for this number and purpose, after the send limits. The caller sends it.
 * Older unused codes for the same purpose stop working (only the newest is checked).
 */
export async function issueOtp(phone: string, purpose = "login"): Promise<{ ok: true; code: string; resendIn: number; expiresIn: number } | Fail> {
  const now = new Date();
  const recent = await db.otpCode.findMany({ where: { phone, purpose, createdAt: { gt: new Date(+now - OTP.windowMs) } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const wait = resendWait(recent[0]?.createdAt, now);
  if (wait > 0) return { ok: false, error: `Please wait ${wait} seconds before asking for another code.`, code: "otp_wait", status: 429, retryAfter: wait };
  if (recent.length >= OTP.maxSends) {
    const free = Math.ceil((+recent[recent.length - 1].createdAt + OTP.windowMs - +now) / 60_000);
    return { ok: false, error: "Too many attempts. Please try again in 10 minutes.", code: "otp_too_many_sends", status: 429, retryAfter: free * 60 };
  }
  const code = String(crypto.randomInt(10 ** (OTP.length - 1), 10 ** OTP.length));
  await db.otpCode.create({ data: { phone, purpose, code: hashOtp(phone, code), expiresAt: new Date(+now + OTP.ttlMs) } });
  return { ok: true, code, resendIn: OTP.resendAfterS, expiresIn: Math.round(OTP.ttlMs / 1000) };
}

const sameHash = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Checks the newest unexpired code for this number and purpose. A right code is used up. */
export async function checkOtp(phone: string, purpose: string, code: string): Promise<{ ok: true } | Fail> {
  if (!new RegExp(`^\\d{${OTP.length}}$`).test(code)) return { ok: false, error: "Enter the 6-digit code", code: "otp_code_required", status: 400 };
  const otp = await db.otpCode.findFirst({ where: { phone, purpose, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  if (!otp) return { ok: false, error: "Code expired. Please request a new one.", code: "otp_expired", status: 400 };
  if (otp.attempts >= OTP.maxWrong) return { ok: false, error: "Too many wrong attempts. Request a new code.", code: "otp_too_many_wrong", status: 429 };
  if (!sameHash(otp.code, hashOtp(phone, code))) {
    await db.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    return { ok: false, error: "That code is not correct", code: "otp_wrong", status: 400 };
  }
  await db.otpCode.deleteMany({ where: { phone, purpose } });
  return { ok: true };
}
