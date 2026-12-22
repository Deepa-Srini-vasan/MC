import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import { limitRequestShared } from "@/lib/core/rateLimit";
import { customerPasswordProblem, normaliseEmail } from "@/lib/auth/customerPasswordRules";

/**
 * Turn on (or change) email + password login for the logged-in customer, or turn it off with { off: true }.
 * Being logged in (by mobile code or password) is the proof of identity, so no old password is asked for:
 * that is also how a forgotten password is reset.
 */
export async function POST(req: Request) {
  const limited = await limitRequestShared(req, "passwordSet");
  if (limited) return limited;
  const user = await currentUser();
  if (!user || user.role !== "CUSTOMER") return NextResponse.json({ error: "Please log in", code: "login_required" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (body.off === true) {
    await db.user.update({ where: { id: user.id }, data: { loginEmail: null, password: null, failedLogins: 0, lockedUntil: null } });
    return NextResponse.json({ ok: true, email: null });
  }
  const email = normaliseEmail(String(body.email ?? ""));
  if (!email) return NextResponse.json({ error: "Enter a valid email", code: "email_invalid" }, { status: 400 });
  const password = String(body.password ?? "");
  const problem = customerPasswordProblem(password);
  if (problem === "password_short") return NextResponse.json({ error: "Use at least 8 characters", code: problem }, { status: 400 });
  if (problem) return NextResponse.json({ error: "Use letters and at least one number, and avoid easy passwords", code: problem }, { status: 400 });
  const taken = await db.user.findUnique({ where: { loginEmail: email }, select: { id: true } });
  if (taken && taken.id !== user.id) return NextResponse.json({ error: "That email already logs in to another account", code: "email_taken" }, { status: 409 });
  await db.user.update({
    where: { id: user.id },
    data: { loginEmail: email, password: await bcrypt.hash(password, 10), failedLogins: 0, lockedUntil: null, ...(user.email ? {} : { email }) },
  });
  return NextResponse.json({ ok: true, email });
}
