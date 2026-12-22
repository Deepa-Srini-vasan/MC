"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { createSession, currentUser, readSession } from "@/lib/auth/auth";
import { hashOtp } from "@/lib/auth/otp";
import { notify } from "@/lib/messaging/notify";
import { limitKey, limitKeyShared } from "@/lib/core/rateLimit";
import { walletBalance } from "@/lib/payments/wallet";
import { cancelDeletion, createDataRequest, notifyRequester, scheduleDeletion, setMarketingConsent } from "@/lib/core/privacy";
import { isSessionFresh, type DeletionBlock } from "@/lib/core/privacyRules";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";

type Result = { error?: string; ok?: string; devCode?: string; blocks?: DeletionBlock[] } | undefined;

async function customer() {
  const u = await currentUser();
  if (!u || u.role !== "CUSTOMER") throw new Error((await getT())("account.errors.loginAgain"));
  return u;
}

const refresh = () => revalidatePath("/account/privacy");

/** Step 1 of the re-check: a fresh code to the account's own number (never a number typed in the form). */
export async function sendPrivacyCode(_prev: Result, _fd: FormData): Promise<Result> {
  const u = await customer();
  const t = await getT();
  const recent = await db.otpCode.count({ where: { phone: u.phone, purpose: "login", createdAt: { gt: new Date(Date.now() - 10 * 60_000) } } });
  if (recent >= 3 || (await limitKeyShared("otpSend", `privacy:${u.id}`))) return { error: t("privacy.reauth.errors.tooMany") };
  const code = String(crypto.randomInt(100000, 1000000));
  await db.otpCode.create({ data: { phone: u.phone, code: hashOtp(u.phone, code), expiresAt: new Date(Date.now() + 5 * 60_000) } });
  await notify("SMS", u.phone, "login_otp", `${code} is your Nutri Foodzee login code. It expires in 5 minutes.`);
  return { ok: t("privacy.reauth.sent", { phone: u.phone }), ...(process.env.NODE_ENV !== "production" ? { devCode: code } : {}) };
}

/** Step 2: a correct code restarts the session, so "signed in within the last 15 minutes" is true again. */
export async function verifyPrivacyCode(_prev: Result, fd: FormData): Promise<Result> {
  const u = await customer();
  const t = await getT();
  const code = String(fd.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) return { error: t("privacy.reauth.errors.code") };
  if ((await limitKeyShared("otpVerify", `privacy:${u.id}`))) return { error: t("privacy.reauth.errors.tooManyWrong") };
  const otp = await db.otpCode.findFirst({ where: { phone: u.phone, purpose: "login", expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
  if (!otp) return { error: t("privacy.reauth.errors.expired") };
  if (otp.attempts >= 5) return { error: t("privacy.reauth.errors.tooManyWrong") };
  if (otp.code !== hashOtp(u.phone, code)) {
    await db.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    return { error: t("privacy.reauth.errors.wrong") };
  }
  await db.otpCode.deleteMany({ where: { phone: u.phone } });
  await createSession(u.id, u.role);
  refresh();
  return { ok: t("privacy.reauth.verified") };
}

export async function requestCorrection(_prev: Result, fd: FormData): Promise<Result> {
  const u = await customer();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const message = String(fd.get("message") ?? "").trim();
  if (message.length < 10 || message.length > 2000) return { error: t("privacy.correct.errors.message") };
  const open = await db.dataRequest.count({ where: { userId: u.id, status: "OPEN", createdAt: { gt: new Date(Date.now() - 86_400_000) } } });
  if (open >= 3 || limitKey("privacyRequest", u.id)) return { error: t("privacy.correct.errors.tooMany") };
  const r = await createDataRequest({ type: "CORRECTION", source: "CUSTOMER", userId: u.id, message });
  await notifyRequester(r, "privacy_request_received", `We've received your correction request ${r.number}. We'll reply by ${r.dueAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}.`);
  refresh();
  return { ok: t("privacy.correct.sent", { number: r.number, date: formatDate(r.dueAt, locale) }) };
}

/** One-tap marketing consent (same flag as the account page switch and the unsubscribe link). */
export async function setMarketing(fd: FormData) {
  const s = await readSession();
  if (!s || s.role !== "CUSTOMER") return;
  await setMarketingConsent(s.uid, fd.get("on") === "1", "PRIVACY_PAGE");
  refresh();
  revalidatePath("/account");
}

export async function requestDeletion(_prev: Result, fd: FormData): Promise<Result> {
  const u = await customer();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const s = await readSession();
  if (!s || !isSessionFresh(s.iat, new Date())) return { error: t("privacy.delete.errors.fresh") };
  if (fd.get("confirm") !== "on") return { error: t("privacy.delete.errors.confirm") };
  // The amount the customer saw and agreed to give up. If the balance grew since, the check fails and they see the new amount.
  const seen = Math.max(0, Math.floor(Number(fd.get("waivePaise")) || 0));
  const waived = fd.get("waive") === "on" ? Math.min(seen, await walletBalance(u.id)) : 0;
  const res = await scheduleDeletion(u.id, { walletWaivedPaise: waived, source: "CUSTOMER", actor: "customer" });
  refresh();
  if (!res.ok) return { blocks: res.blocks };
  return { ok: t("privacy.delete.scheduled", { date: formatDate(res.request.scheduledFor ?? new Date(), locale) }) };
}

export async function keepAccount(_fd: FormData) {
  const u = await customer();
  await cancelDeletion(u.id, "customer");
  refresh();
  revalidatePath("/account");
}
