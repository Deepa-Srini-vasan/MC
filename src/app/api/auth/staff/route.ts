import { redirectTo } from "@/lib/core/http";
import bcrypt from "bcryptjs";
import { db } from "@/lib/core/db";
import { createSession, isStaff, needsTwoStepSetup, normalisePhone } from "@/lib/auth/auth";
import { addFailure, clearPending2fa, clientIp, recordAttempt, setPending2fa, userAgentOf } from "@/lib/auth/staffSecurity";
import { staffLimitShared } from "@/lib/core/rateLimit";

// Used when the number isn't a staff account, so a wrong number takes as long as a wrong password.
const DUMMY_HASH = "$2b$10$i5IF7q4m8rx7yMksNT.Wl.DEM4GnGItdqFQRRc3QbyMuxtxdhWcYW";

export async function POST(req: Request) {
  const fd = await req.formData();
  const rawPhone = String(fd.get("phone") ?? "");
  const phone = normalisePhone(rawPhone);
  const password = String(fd.get("password") ?? "");
  const ip = clientIp(req.headers);
  const ua = userAgentOf(req.headers);
  const back = (error: string) => redirectTo(`/admin/login?error=${error}`);
  if (!(await staffLimitShared(`pw:${ip}`))) return back("busy");
  if (!phone || !password) return back("1");

  const user = await db.user.findUnique({ where: { phone } });
  const staff = user && isStaff(user.role) && user.password ? user : null;
  const passwordOk = await bcrypt.compare(password, staff?.password ?? DUMMY_HASH);
  const log = (ok: boolean, reason: Parameters<typeof recordAttempt>[0]["reason"]) => recordAttempt({ phone, userId: staff?.id, ok, reason, ip, userAgent: ua });

  // Locked and wrong-number answers look the same as a wrong password, so they don't reveal
  // which numbers have staff accounts. The message explains the 15-minute pause.
  if (!staff) {
    await log(false, "BAD_PASSWORD");
    return back("1");
  }
  if (staff.lockedUntil && staff.lockedUntil > new Date()) {
    await log(false, "LOCKED");
    return back("1");
  }
  if (!passwordOk) {
    await addFailure(staff);
    await log(false, "BAD_PASSWORD");
    return back("1");
  }
  if (!staff.staffActive) {
    await log(false, "INACTIVE");
    return back("inactive");
  }

  if (staff.totpEnabled) {
    // Password is right; the session starts only after the authenticator code.
    await log(true, "PASSWORD_OK");
    await setPending2fa(staff.id);
    return redirectTo("/admin/login?step=code");
  }

  await db.user.update({ where: { id: staff.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
  const session = await db.staffSession.create({ data: { userId: staff.id, ip, userAgent: ua, method: "PASSWORD" } });
  await createSession(staff.id, staff.role, { sid: session.id });
  await clearPending2fa();
  await log(true, "OK");
  if (staff.mustChangePassword) return redirectTo("/admin/account?first=1");
  if (await needsTwoStepSetup(staff)) return redirectTo("/admin/account?setup2fa=1");
  return redirectTo("/admin");
}
