import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { createSession, normalisePhone } from "@/lib/auth/auth";
import { checkOtp } from "@/lib/auth/otp";
import { limitRequestShared } from "@/lib/core/rateLimit";
import { setMarketingConsent } from "@/lib/core/privacy";

export async function POST(req: Request) {
  const limited = await limitRequestShared(req, "otpVerify");
  if (limited) return limited;
  const body = await req.json().catch(() => ({}));
  const phone = normalisePhone(String(body.phone ?? ""));
  const code = String(body.code ?? "").trim();
  if (!phone) return NextResponse.json({ error: "Enter the 6-digit code", code: "otp_code_required" }, { status: 400 });

  const r = await checkOtp(phone, "login", code);
  if (!r.ok) return NextResponse.json({ error: r.error, code: r.code }, { status: r.status });

  // WhatsApp offers are opt-in (QA-093): new accounts start without them unless the box was ticked.
  const optIn = body.whatsappOffers === true;
  const existing = await db.user.findUnique({ where: { phone }, select: { id: true } });
  const user = await db.user.upsert({ where: { phone }, update: {}, create: { phone, marketingOptOut: !optIn } });
  if (existing && optIn && user.role === "CUSTOMER") await setMarketingConsent(user.id, true, "LOGIN");
  if (!existing && optIn) await db.consentEvent.create({ data: { userId: user.id, purpose: "MARKETING_WHATSAPP", granted: true, source: "LOGIN" } });
  if (user.role !== "CUSTOMER") {
    return NextResponse.json({ error: "Staff accounts sign in at /admin/login", code: "otp_staff_account" }, { status: 403 });
  }
  if (user.blocked) return NextResponse.json({ error: "This account is on hold. Please contact support.", code: "account_on_hold" }, { status: 403 });
  await createSession(user.id, user.role);
  return NextResponse.json({ ok: true, needsName: !user.name });
}
