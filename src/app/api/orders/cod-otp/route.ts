import { NextResponse } from "next/server";
import { normalisePhone, readSession } from "@/lib/auth/auth";
import { notify } from "@/lib/messaging/notify";
import { limitRequestShared } from "@/lib/core/rateLimit";
import { issueOtp } from "@/lib/auth/otp";
import { COD_OTP_PURPOSE } from "@/lib/orders/codOtp";

/** Sends the high-value COD code to the delivery number. COD needs a logged-in customer. */
export async function POST(req: Request) {
  const limited = await limitRequestShared(req, "otpSend");
  if (limited) return limited;
  if (!(await readSession())) return NextResponse.json({ error: "Please log in first" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const phone = normalisePhone(String(body.phone ?? ""));
  if (!phone) return NextResponse.json({ error: "Enter a valid 10-digit mobile number", code: "phone_invalid" }, { status: 400 });
  const r = await issueOtp(phone, COD_OTP_PURPOSE);
  if (!r.ok) return NextResponse.json({ error: r.error, code: r.code, retryAfter: r.retryAfter }, { status: r.status });
  await notify("SMS", phone, "cod_otp", `${r.code} is your Nutri Foodzee code to confirm your cash on delivery order. It expires in 5 minutes.`, { code: r.code });
  return NextResponse.json({ ok: true, resendIn: r.resendIn, ...(process.env.NODE_ENV !== "production" ? { devCode: r.code } : {}) });
}
