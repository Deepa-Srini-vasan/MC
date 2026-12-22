import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { createSession, currentUser, normalisePhone } from "@/lib/auth/auth";
import { notify } from "@/lib/messaging/notify";
import { limitRequestShared } from "@/lib/core/rateLimit";
import { changePurpose, checkOtp, maskPhone } from "@/lib/auth/otp";

/**
 * Change mobile number, step 2: the code from the new number. The account moves to the new number,
 * other devices are signed out, and the old number gets a heads-up in case it wasn't the owner.
 */
export async function POST(req: Request) {
  const limited = await limitRequestShared(req, "otpVerify");
  if (limited) return limited;
  const u = await currentUser();
  if (!u || u.role !== "CUSTOMER") return NextResponse.json({ error: "Please log in again", code: "login_required" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const phone = normalisePhone(String(body.phone ?? ""));
  if (!phone) return NextResponse.json({ error: "Enter a valid 10-digit mobile number", code: "phone_invalid" }, { status: 400 });

  const r = await checkOtp(phone, changePurpose(u.id), String(body.code ?? "").trim());
  if (!r.ok) return NextResponse.json({ error: r.error, code: r.code }, { status: r.status });

  const oldPhone = u.phone;
  try {
    await db.user.update({ where: { id: u.id }, data: { phone, sessionsValidFrom: new Date() } });
  } catch {
    // Someone else signed up with this number in the meantime (phone is unique).
    return NextResponse.json({ error: "Another account already uses this number. Log in with it, or contact us to merge the accounts.", code: "phone_taken" }, { status: 409 });
  }
  // A fresh sign-in for this device (the old one is from before the change).
  await createSession(u.id, u.role);
  await notify("WHATSAPP", oldPhone, "phone_changed", `The mobile number on your Nutri Foodzee account was changed to +91 ${maskPhone(phone)}. If you didn't do this, please contact us right away.`).catch(() => {});
  revalidatePath("/account");
  revalidatePath("/account/profile");
  return NextResponse.json({ ok: true, phone });
}
