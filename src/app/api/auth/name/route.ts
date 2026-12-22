import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { readSession } from "@/lib/auth/auth";
import { checkEmail, checkName } from "@/lib/auth/otpRules";
import { limitRequestShared } from "@/lib/core/rateLimit";

/** First sign-in: "What should we call you?" (name, and an email for receipts if they like). */
export async function POST(req: Request) {
  const limited = await limitRequestShared(req, "otpVerify");
  if (limited) return limited;
  const s = await readSession();
  if (!s || s.role !== "CUSTOMER") return NextResponse.json({ error: "Please log in again", code: "login_required" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const name = checkName(body.name);
  if (!name) return NextResponse.json({ error: "Enter your name (2 to 80 letters)", code: "name_invalid" }, { status: 400 });
  const email = checkEmail(body.email);
  if (email === false) return NextResponse.json({ error: "Enter a valid email", code: "email_invalid" }, { status: 400 });
  const u = await db.user.findUnique({ where: { id: s.uid }, select: { email: true } });
  await db.user.update({ where: { id: s.uid }, data: { name, ...(email && !u?.email ? { email } : {}) } });
  return NextResponse.json({ ok: true });
}
