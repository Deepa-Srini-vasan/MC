import { NextResponse } from "next/server";
import { normalisePhone } from "@/lib/auth/auth";
import { notify } from "@/lib/messaging/notify";
import { limitRequestShared } from "@/lib/core/rateLimit";
import { issueOtp, isOtpChannel, whatsappOtpAvailable } from "@/lib/auth/otp";

/** What the login form can offer (WhatsApp only when it is set up). */
export async function GET() {
  return NextResponse.json({ whatsapp: whatsappOtpAvailable() });
}

export async function POST(req: Request) {
  const limited = await limitRequestShared(req, "otpSend");
  if (limited) return limited;
  const body = await req.json().catch(() => ({}));
  const phone = normalisePhone(String(body.phone ?? ""));
  if (!phone) return NextResponse.json({ error: "Enter a valid 10-digit mobile number", code: "phone_invalid" }, { status: 400 });
  const channel = isOtpChannel(body.channel) ? body.channel : "SMS";
  if (channel === "WHATSAPP" && !whatsappOtpAvailable()) {
    return NextResponse.json({ error: "Codes on WhatsApp aren't available right now. Please use SMS.", code: "otp_whatsapp_off" }, { status: 400 });
  }

  const r = await issueOtp(phone, "login");
  if (!r.ok) return NextResponse.json({ error: r.error, code: r.code, retryAfter: r.retryAfter }, { status: r.status, headers: r.retryAfter ? { "Retry-After": String(r.retryAfter) } : undefined });
  await notify(channel, phone, "login_otp", `${r.code} is your Nutri Foodzee login code. It expires in 5 minutes.`, { code: r.code });

  // Same answer whether or not the number has an account, so the form can't be used to look up customers.
  // In local development there is no SMS provider, so the code is returned to show on screen.
  return NextResponse.json({
    ok: true, channel, resendIn: r.resendIn, expiresIn: r.expiresIn,
    ...(process.env.NODE_ENV !== "production" ? { devCode: r.code } : {}),
  });
}
