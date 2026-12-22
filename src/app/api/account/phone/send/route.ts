import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { currentUser, normalisePhone } from "@/lib/auth/auth";
import { notify } from "@/lib/messaging/notify";
import { limitRequestShared } from "@/lib/core/rateLimit";
import { changePurpose, issueOtp, isOtpChannel, whatsappOtpAvailable } from "@/lib/auth/otp";

/** Change mobile number, step 1: send a code to the new number. */
export async function POST(req: Request) {
  const limited = await limitRequestShared(req, "otpSend");
  if (limited) return limited;
  const u = await currentUser();
  if (!u || u.role !== "CUSTOMER") return NextResponse.json({ error: "Please log in again", code: "login_required" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const phone = normalisePhone(String(body.phone ?? ""));
  if (!phone) return NextResponse.json({ error: "Enter a valid 10-digit mobile number", code: "phone_invalid" }, { status: 400 });
  if (phone === u.phone) return NextResponse.json({ error: "That's already your number", code: "phone_same" }, { status: 400 });
  if (await db.user.findUnique({ where: { phone }, select: { id: true } })) {
    return NextResponse.json({ error: "Another account already uses this number. Log in with it, or contact us to merge the accounts.", code: "phone_taken" }, { status: 409 });
  }
  const channel = isOtpChannel(body.channel) && body.channel === "WHATSAPP" && whatsappOtpAvailable() ? "WHATSAPP" : "SMS";
  const r = await issueOtp(phone, changePurpose(u.id));
  if (!r.ok) return NextResponse.json({ error: r.error, code: r.code, retryAfter: r.retryAfter }, { status: r.status });
  await notify(channel, phone, "login_otp", `${r.code} is your Nutri Foodzee login code. It expires in 5 minutes.`, { code: r.code });
  return NextResponse.json({ ok: true, channel, resendIn: r.resendIn, expiresIn: r.expiresIn, ...(process.env.NODE_ENV !== "production" ? { devCode: r.code } : {}) });
}
