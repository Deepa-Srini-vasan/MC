import { cache } from "react";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { db } from "@/lib/core/db";

import { SESSION_COOKIE as COOKIE } from "@/lib/core/cookieList";
const secret = () => {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters)");
  // The example value from .env.example (or any "change-me" placeholder) must never sign live sessions.
  if (process.env.NODE_ENV === "production" && /change-?me|dev-only|example/i.test(s)) throw new Error("SESSION_SECRET is still the example value: set a long random secret (e.g. openssl rand -hex 32)");
  return new TextEncoder().encode(s);
};

export const STAFF_ROLES = ["ADMIN", "MANAGER", "SALES", "WAREHOUSE", "SUPPORT", "ACCOUNTS", "DELIVERY"] as const;
export type Role = "CUSTOMER" | (typeof STAFF_ROLES)[number];

/** `sid` links a staff token to its StaffSession row (see "Where you're signed in"). */
export async function createSession(userId: string, role: string, opts: { sid?: string } = {}) {
  const token = await new SignJWT(opts.sid ? { uid: userId, role, sid: opts.sid } : { uid: userId, role })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export async function readSession(): Promise<{ uid: string; role: Role; iat: number; sid?: string } | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    // A deleted customer account (privacy request) is signed out everywhere, even with an old token, and so are
    // sign-ins from before "Log out of all devices" or a mobile number change.
    const [uid, iat] = [String(payload.uid), Number(payload.iat ?? 0)];
    const sid = typeof payload.sid === "string" ? payload.sid : undefined;
    let role = String(payload.role) as Role;
    if (role === "CUSTOMER") {
      if (!(await customerTokenOk(uid, iat))) return null;
    } else {
      // Staff: switched off, signed out by an admin or from before a password change = signed out here too.
      // The role is today's one, not the one from when they signed in.
      const now = await staffTokenRole(uid, iat, sid);
      if (!now) return null;
      role = now;
    }
    return { uid, role, iat, ...(sid ? { sid } : {}) };
  } catch {
    return null;
  }
}

/** Whether a customer token still counts: the account exists, isn't deleted, and the token isn't from before a sign-out-everywhere (cached per request). */
const customerTokenOk = cache(async (uid: string, iat: number) => {
  const u = await db.user.findUnique({ where: { id: uid }, select: { deletedAt: true, sessionsValidFrom: true } });
  if (!u || u.deletedAt) return false;
  // iat is in whole seconds; a token made in the same second as the cut-off still counts (that's this device's fresh one).
  return !u.sessionsValidFrom || iat * 1000 >= u.sessionsValidFrom.getTime() - 1000;
});

/** Whether a staff sign-in from `iat` (session `sid`, if it has one) still counts for this staff account. */
export function staffSignInOk(
  user: { id: string; staffActive: boolean; passwordChangedAt: Date | null }, iat: number, session: { userId: string; revokedAt: Date | null } | null | undefined,
) {
  if (!user.staffActive) return false;
  if (user.passwordChangedAt && iat * 1000 < user.passwordChangedAt.getTime() - 1000) return false;
  // undefined = an older staff token without a session id; null = its session row is gone.
  return session === undefined || (!!session && session.userId === user.id && !session.revokedAt);
}

/** The current role behind a staff token, or null when the token no longer counts (cached per request). */
const staffTokenRole = cache(async (uid: string, iat: number, sid?: string): Promise<Role | null> => {
  const [u, ss] = await Promise.all([
    db.user.findUnique({ where: { id: uid }, select: { id: true, role: true, staffActive: true, passwordChangedAt: true } }),
    sid ? db.staffSession.findUnique({ where: { id: sid }, select: { userId: true, revokedAt: true } }) : undefined,
  ]);
  return u && isStaff(u.role) && staffSignInOk(u, iat, ss) ? (u.role as Role) : null;
});

export async function currentUser() {
  const s = await readSession();
  if (!s) return null;
  const user = await db.user.findUnique({ where: { id: s.uid } });
  if (!user) return null;
  // Customers blocked by staff are treated as signed out everywhere on the storefront.
  if (user.role === "CUSTOMER" && (user.blocked || user.deletedAt)) return null;
  // Staff: deactivated accounts, and sessions from before a password change, are signed out.
  if (isStaff(user.role)) {
    // Tokens tied to a StaffSession row are signed out when that session is revoked.
    // (Older staff tokens without a session id, and all customer tokens, skip this.)
    const ss = s.sid ? await db.staffSession.findUnique({ where: { id: s.sid } }) : undefined;
    if (!staffSignInOk(user, s.iat, ss)) return null;
    if (ss) {
      if (Date.now() - ss.lastSeenAt.getTime() > 5 * 60_000) {
        await db.staffSession.update({ where: { id: ss.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
      }
    }
  }
  return user;
}

// ---- Two-step login policy ----
export const REQUIRE_2FA_ADMINS = "security.require2faForAdmins";
export const REQUIRE_2FA_ALL = "security.require2faAllStaff";

/** The store's "require two-step login" switches (Staff & roles → Security). */
export async function twoStepPolicy() {
  const rows = await db.setting.findMany({ where: { key: { in: [REQUIRE_2FA_ADMINS, REQUIRE_2FA_ALL] } } });
  const on = (k: string) => rows.some((r) => r.key === k && r.value === "1");
  return { admins: on(REQUIRE_2FA_ADMINS), allStaff: on(REQUIRE_2FA_ALL) };
}

/** True when this staff member must set up two-step login before using the panel. */
export async function needsTwoStepSetup(user: { role: string; totpEnabled: boolean }) {
  if (!isStaff(user.role) || user.totpEnabled) return false;
  // Without an encryption key (production misconfiguration) enrolment is impossible, so don't lock people out.
  if (process.env.NODE_ENV === "production" && !process.env.TOTP_ENC_KEY) return false;
  const p = await twoStepPolicy();
  return p.allStaff || (p.admins && user.role === "ADMIN");
}

export function isStaff(role?: string | null) {
  return !!role && (STAFF_ROLES as readonly string[]).includes(role);
}

/** Which admin areas each staff role may use. */
export const ROLE_ACCESS: Record<string, string[]> = {
  ADMIN: ["dashboard", "reports", "books", "orders", "products", "inventory", "coupons", "customers", "subscriptions", "reviews", "b2b", "settings", "users", "delivery"],
  MANAGER: ["dashboard", "reports", "books", "orders", "products", "inventory", "coupons", "customers", "subscriptions", "reviews", "b2b", "delivery"],
  SALES: ["dashboard", "orders", "customers", "b2b"],
  WAREHOUSE: ["dashboard", "orders", "inventory", "delivery"],
  SUPPORT: ["dashboard", "orders", "customers", "subscriptions", "reviews"],
  // Accounts: invoices (via orders), payments and refunds, GST reports, credit notes and business dues; no products, stock or settings.
  ACCOUNTS: ["dashboard", "reports", "books", "orders", "b2b"],
  // Riders: only their own assigned local deliveries (Orders → Local deliveries shows them the rider screen).
  DELIVERY: ["delivery"],
};

/** What each staff role is for, shown on the staff screens. */
export const ROLE_INFO: Record<string, { label: string; can: string }> = {
  ADMIN: { label: "Admin", can: "Everything, including reports, settings and staff accounts" },
  MANAGER: { label: "Manager", can: "Reports, orders, products, stock, coupons, customers, subscriptions, reviews and business accounts" },
  SALES: { label: "Sales", can: "Business accounts, quotes and leads, plus orders and customers" },
  WAREHOUSE: { label: "Warehouse", can: "Orders (pick, pack, ship) and inventory" },
  SUPPORT: { label: "Support", can: "Orders, customers, subscriptions and reviews (refunds up to the Support refund limit in Settings)" },
  ACCOUNTS: { label: "Accounts", can: "Accounts books (expenses, vouchers, bank, P&L, balance sheet), invoices, payments and refunds, GST reports, credit notes and business dues (credit terms); can't pack, ship or cancel orders, approve businesses or price quotes; no product, stock or settings changes" },
  DELIVERY: { label: "Delivery rider", can: "Only their own local deliveries for the day: call the customer, open the map, collect COD, record proof of delivery" },
};

export async function requireStaff(area: string) {
  const user = await currentUser();
  if (!user || !isStaff(user.role)) return null;
  // "account" (own profile and password) is open to every staff member.
  if (area !== "account" && !ROLE_ACCESS[user.role]?.includes(area)) return null;
  // When the store requires two-step login, only My account (where it's set up) works until enrolled.
  if (area !== "account" && (await needsTwoStepSetup(user))) return null;
  return user;
}

export type Viewer = { uid: string; staff: boolean };

/**
 * Who is looking at a private page or file that belongs to a customer: `staff` is true only for staff whose
 * role may open this area. Everyone else (riders included) can only be shown what is their own.
 */
export async function viewerFor(area: string): Promise<Viewer | null> {
  const user = await currentUser();
  return user ? { uid: user.id, staff: !!(await requireStaff(area)) } : null;
}

export const MIN_PASSWORD = 10;
/** Returns an error message, or null if the password is acceptable. */
export function checkPassword(pw: string) {
  if (pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters`;
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Use letters and at least one number";
  if (/^(.)\1+$/.test(pw) || /password|admin123|12345678/i.test(pw)) return "That password is too easy to guess";
  return null;
}

/** Normalise Indian mobile numbers to 10 digits. Returns null if invalid. */
export function normalisePhone(input: string) {
  const digits = input.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}
