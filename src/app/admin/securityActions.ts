"use server";
import { staffLimitShared } from "@/lib/core/rateLimit";

import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { db } from "@/lib/core/db";
import { logActivity } from "@/lib/core/audit";
import { notify } from "@/lib/messaging/notify";
import { createSession, isStaff, readSession, requireStaff, REQUIRE_2FA_ADMINS, REQUIRE_2FA_ALL } from "@/lib/auth/auth";
import { encryptSecret, totpKeyAvailable } from "@/lib/core/crypto";
import { generateSecret, generateRecoveryCodes, groupKey, otpauthUri } from "@/lib/auth/totp";
import {
  checkTotpForUser, clientIp, forgetTotpStep, hashRecoveryCodes, revokeAllSessions, spendRecoveryCode, userAgentOf,
} from "@/lib/auth/staffSecurity";

type Result = { error?: string; ok?: string } | undefined;
export type SetupState = { error?: string; qr?: string; key?: string } | undefined;
export type CodesState = { error?: string; ok?: string; codes?: string[] } | undefined;

async function me() {
  const u = await requireStaff("account");
  if (!u) throw new Error("Please sign in again");
  return u;
}
async function admin() {
  const u = await requireStaff("users");
  if (!u || u.mustChangePassword) throw new Error("Only admins can do this");
  return u;
}
const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** Slows down guessing of codes from inside a signed-in session. */
async function codeGuard(userId: string) {
  if (!(await staffLimitShared(`acct-code:${userId}`, 10))) throw new Error("Too many tries. Please wait 15 minutes and try again.");
}

/** A 6-digit app code or a recovery code (used up if it matches). */
async function checkAnyCode(user: { id: string; totpSecret: string | null; totpRecoveryCodes: string | null }, raw: string) {
  const code = raw.trim();
  if (/^\d{3}\s?\d{3}$/.test(code)) return checkTotpForUser(user, code.replace(/\s/g, ""));
  return code ? spendRecoveryCode(user, code) : false;
}

// ---------------- Enrolment ----------------

export async function beginTwoStepSetup(): Promise<SetupState> {
  try {
    const u = await me();
    if (u.totpEnabled) return { error: "Two-step login is already on." };
    if (!totpKeyAvailable()) return { error: "Two-step login can’t be switched on yet: the server’s encryption key (TOTP_ENC_KEY) isn’t set. Please ask your developer." };
    const secret = generateSecret();
    // Saved now (encrypted) but not switched on until a code from the app is confirmed.
    await db.user.update({ where: { id: u.id }, data: { totpSecret: encryptSecret(secret), totpEnabled: false, totpRecoveryCodes: null, totpEnabledAt: null } });
    const svg = await QRCode.toString(otpauthUri(secret, u.phone), { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#2f2560", light: "#ffffff" } });
    return { qr: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, key: groupKey(secret) };
  } catch (e) {
    return { error: msg(e, "Could not start set-up") };
  }
}

export async function confirmTwoStepSetup(_prev: CodesState, fd: FormData): Promise<CodesState> {
  try {
    const u = await me();
    await codeGuard(u.id);
    if (u.totpEnabled) return { error: "Two-step login is already on." };
    if (!u.totpSecret) return { error: "Set-up has expired. Please start again." };
    const code = String(fd.get("code") ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) return { error: "Enter the 6-digit code from your app" };
    // Also remembers the code's time step, so the same code can't be replayed at sign-in.
    if (!(await checkTotpForUser(u, code))) return { error: "That code didn’t match. Check the time on your phone is set automatically, then try the newest code." };
    const codes = generateRecoveryCodes();
    await db.user.update({ where: { id: u.id }, data: { totpEnabled: true, totpEnabledAt: new Date(), totpRecoveryCodes: await hashRecoveryCodes(codes) } });
    await logActivity(u.phone, "users", "turned on two-step login", { target: u.name ?? u.phone });
    revalidatePath("/admin", "layout");
    return { ok: "Two-step login is on.", codes };
  } catch (e) {
    return { error: msg(e, "Could not turn on two-step login") };
  }
}

export async function cancelTwoStepSetup() {
  const u = await me();
  if (!u.totpEnabled) await db.user.update({ where: { id: u.id }, data: { totpSecret: null } });
  revalidatePath("/admin/account");
}

export async function turnOffTwoStep(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await me();
    await codeGuard(u.id);
    if (!u.totpEnabled) return { error: "Two-step login is already off." };
    const password = String(fd.get("password") ?? "");
    if (!u.password || !(await bcrypt.compare(password, u.password))) return { error: "Your password is not correct" };
    if (!(await checkAnyCode(u, String(fd.get("code") ?? "")))) return { error: "That code didn’t work. Use the newest code from your app, or a recovery code." };
    await db.user.update({ where: { id: u.id }, data: { totpEnabled: false, totpSecret: null, totpRecoveryCodes: null, totpEnabledAt: null } });
    await forgetTotpStep(u.id);
    await logActivity(u.phone, "users", "turned off two-step login", { target: u.name ?? u.phone });
    revalidatePath("/admin", "layout");
    return { ok: "Two-step login is off. You’ll sign in with just your password." };
  } catch (e) {
    return { error: msg(e, "Could not turn off two-step login") };
  }
}

export async function regenerateRecoveryCodes(_prev: CodesState, fd: FormData): Promise<CodesState> {
  try {
    const u = await me();
    await codeGuard(u.id);
    if (!u.totpEnabled) return { error: "Turn on two-step login first." };
    if (!(await checkAnyCode(u, String(fd.get("code") ?? "")))) return { error: "That code didn’t work. Use the newest code from your app." };
    const codes = generateRecoveryCodes();
    await db.user.update({ where: { id: u.id }, data: { totpRecoveryCodes: await hashRecoveryCodes(codes) } });
    await logActivity(u.phone, "users", "made new recovery codes", { target: u.name ?? u.phone });
    revalidatePath("/admin/account");
    return { ok: "New recovery codes are ready. Your old codes no longer work.", codes };
  } catch (e) {
    return { error: msg(e, "Could not make new codes") };
  }
}

// ---------------- My sessions ----------------

export async function signOutSession(fd: FormData) {
  const u = await me();
  const id = String(fd.get("id"));
  const current = (await readSession())?.sid;
  if (id === current) throw new Error("Use Log out to sign out of this device");
  await db.staffSession.updateMany({ where: { id, userId: u.id, revokedAt: null }, data: { revokedAt: new Date() } });
  await logActivity(u.phone, "users", "signed out a device", { target: u.name ?? u.phone });
  revalidatePath("/admin/account");
}

export async function signOutOtherSessions(_prev: Result, _fd: FormData): Promise<Result> {
  try {
    const u = await me();
    let sid = (await readSession())?.sid;
    if (!sid) {
      // This device signed in before sign-ins were tracked: start tracking it so it stays signed in.
      const h = await headers();
      sid = (await db.staffSession.create({ data: { userId: u.id, ip: clientIp(h), userAgent: userAgentOf(h), method: "PASSWORD" } })).id;
    }
    await revokeAllSessions(u.id, sid);
    // Also ends older sign-ins that aren't in the list, then keeps this device signed in.
    await db.user.update({ where: { id: u.id }, data: { passwordChangedAt: new Date() } });
    await createSession(u.id, u.role, { sid });
    await logActivity(u.phone, "users", "signed out all other devices", { target: u.name ?? u.phone });
    revalidatePath("/admin/account");
    return { ok: "All other devices have been signed out." };
  } catch (e) {
    return { error: msg(e, "Could not sign out other devices") };
  }
}

// ---------------- Admin: other staff ----------------

async function staffTarget(id: string, adminId: string) {
  const user = await db.user.findUnique({ where: { id } });
  if (!user || !isStaff(user.role)) throw new Error("Staff member not found");
  if (user.id === adminId) throw new Error("Manage your own sign-ins from My account");
  return user;
}

export async function adminSignOutEverywhere(fd: FormData) {
  const a = await admin();
  const user = await staffTarget(String(fd.get("id")), a.id);
  await revokeAllSessions(user.id);
  await db.user.update({ where: { id: user.id }, data: { passwordChangedAt: new Date() } });
  await logActivity(a.phone, "users", "signed staff member out everywhere", { target: user.name ?? user.phone, targetId: user.id });
  revalidatePath(`/admin/users/${user.id}`);
}

export async function adminResetTwoStep(fd: FormData) {
  const a = await admin();
  const user = await staffTarget(String(fd.get("id")), a.id);
  if (!user.totpEnabled && !user.totpSecret) return;
  await db.user.update({ where: { id: user.id }, data: { totpEnabled: false, totpSecret: null, totpRecoveryCodes: null, totpEnabledAt: null, passwordChangedAt: new Date() } });
  await forgetTotpStep(user.id);
  await revokeAllSessions(user.id);
  await logActivity(a.phone, "users", "reset staff two-step login", { target: user.name ?? user.phone, targetId: user.id });
  await notify(
    "WHATSAPP", user.phone, "staff_2fa_reset",
    `Nutri Foodzee Admin: your two-step login was reset by ${a.name ?? "an admin"}. Sign in with your password and set it up again from My account. If you didn't ask for this, tell an admin straight away.`,
  ).catch(() => {});
  revalidatePath(`/admin/users/${user.id}`);
  revalidatePath("/admin/users");
}

export async function setTwoStepPolicy(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const a = await admin();
    const admins = fd.get("admins") === "on";
    const all = fd.get("all") === "on";
    if ((admins || all) && !totpKeyAvailable()) return { error: "Set TOTP_ENC_KEY on the server before requiring two-step login." };
    for (const [key, on] of [[REQUIRE_2FA_ADMINS, admins], [REQUIRE_2FA_ALL, all]] as const) {
      await db.setting.upsert({ where: { key }, update: { value: on ? "1" : "0" }, create: { key, value: on ? "1" : "0" } });
    }
    await logActivity(a.phone, "settings", "changed two-step login rule", { detail: `admins: ${admins ? "required" : "optional"} · all staff: ${all ? "required" : "optional"}` });
    revalidatePath("/admin/users");
    return { ok: "Saved" };
  } catch (e) {
    return { error: msg(e, "Could not save") };
  }
}
