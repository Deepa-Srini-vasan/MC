import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createSession, normalisePhone } from "@/lib/auth";
import { checkOtp } from "@/lib/otp";
import { limitRequest } from "@/lib/rateLimit";

export async function POST(req: Request) {
  const limited = limitRequest(req, "otpVerify");
  if (limited) return limited;
  const body = await req.json().catch(() => ({}));
  const phone = normalisePhone(String(body.phone ?? ""));
  const code = String(body.code ?? "").trim();
  if (!phone) return NextResponse.json({ error: "Enter the 6-digit code", code: "otp_code_required" }, { status: 400 });

  const r = await checkOtp(phone, "login", code);
  if (!r.ok) return NextResponse.json({ error: r.error, code: r.code }, { status: r.status });

  const user = await db.user.upsert({ where: { phone }, update: {}, create: { phone } });
  if (user.role !== "CUSTOMER") {
    return NextResponse.json({ error: "Staff accounts sign in at /admin/login", code: "otp_staff_account" }, { status: 403 });
  }
  if (user.blocked) return NextResponse.json({ error: "This account is on hold. Please contact support.", code: "account_on_hold" }, { status: 403 });
  await createSession(user.id, user.role);
  return NextResponse.json({ ok: true, needsName: !user.name });
}
