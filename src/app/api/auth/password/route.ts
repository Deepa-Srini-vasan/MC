import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/core/db";
import { createSession } from "@/lib/auth/auth";
import { limitRequestShared } from "@/lib/core/rateLimit";
import { afterWrongPassword, normaliseEmail } from "@/lib/auth/customerPasswordRules";

// Compared when the email has no login, so a wrong email takes as long as a wrong password.
const DUMMY_HASH = "$2b$10$i5IF7q4m8rx7yMksNT.Wl.DEM4GnGItdqFQRRc3QbyMuxtxdhWcYW";
const wrong = () => NextResponse.json({ error: "Wrong email or password", code: "password_wrong" }, { status: 401 });

/** Customer login with email + password (turned on under Account → Profile). Staff use /admin/login. */
export async function POST(req: Request) {
  const limited = await limitRequestShared(req, "passwordLogin");
  if (limited) return limited;
  const body = await req.json().catch(() => ({}));
  const email = normaliseEmail(String(body.email ?? ""));
  const password = String(body.password ?? "");
  if (!email || !password) return NextResponse.json({ error: "Enter your email and password", code: "password_missing" }, { status: 400 });

  const user = await db.user.findUnique({ where: { loginEmail: email } });
  const customer = user && user.role === "CUSTOMER" && user.password && !user.deletedAt ? user : null;
  const ok = await bcrypt.compare(password, customer?.password ?? DUMMY_HASH);
  if (!customer) return wrong();
  if (customer.lockedUntil && customer.lockedUntil > new Date()) {
    return NextResponse.json({ error: "Too many wrong passwords. Try again in 15 minutes, or log in with your mobile number.", code: "password_locked" }, { status: 429 });
  }
  if (!ok) {
    await db.user.update({ where: { id: customer.id }, data: afterWrongPassword(customer.failedLogins, new Date()) });
    return wrong();
  }
  if (customer.blocked) return NextResponse.json({ error: "This account is on hold. Please contact support.", code: "account_on_hold" }, { status: 403 });
  await db.user.update({ where: { id: customer.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await createSession(customer.id, customer.role);
  return NextResponse.json({ ok: true });
}
