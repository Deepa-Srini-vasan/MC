import { redirectTo } from "@/lib/core/http";
import { db } from "@/lib/core/db";
import { createSession, isStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import {
  addFailure, checkTotpForUser, clearPending2fa, clientIp, readPending2fa, recordAttempt, recoveryCodesLeft, spendRecoveryCode, userAgentOf,
} from "@/lib/auth/staffSecurity";
import { staffLimitShared } from "@/lib/core/rateLimit";

/** Second sign-in step: the 6-digit authenticator code, or a one-time recovery code. */
export async function POST(req: Request) {
  const fd = await req.formData();
  const useRecovery = fd.get("mode") === "recovery";
  const code = String(fd.get("code") ?? "").trim().slice(0, 40);
  const ip = clientIp(req.headers);
  const ua = userAgentOf(req.headers);
  const back = (error: string) => redirectTo(`/admin/login?step=code${useRecovery ? "&recovery=1" : ""}&error=${error}`);
  if (!(await staffLimitShared(`code:${ip}`))) return back("busy");

  const uid = await readPending2fa();
  if (!uid) return redirectTo("/admin/login?error=expired");
  const user = await db.user.findUnique({ where: { id: uid } });
  if (!user || !isStaff(user.role) || !user.totpEnabled) {
    await clearPending2fa();
    return redirectTo("/admin/login?error=expired");
  }
  const log = (ok: boolean, reason: Parameters<typeof recordAttempt>[0]["reason"]) => recordAttempt({ phone: user.phone, userId: user.id, ok, reason, ip, userAgent: ua });

  if (!user.staffActive) {
    await clearPending2fa();
    await log(false, "INACTIVE");
    return redirectTo("/admin/login?error=inactive");
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await clearPending2fa();
    await log(false, "LOCKED");
    return redirectTo("/admin/login?error=locked");
  }
  if (!code) return back("empty");

  const ok = useRecovery ? await spendRecoveryCode(user, code) : await checkTotpForUser(user, code);
  if (!ok) {
    const locked = await addFailure(user);
    await log(false, "BAD_CODE");
    if (locked) {
      await clearPending2fa();
      return redirectTo("/admin/login?error=locked");
    }
    return back("code");
  }

  await db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
  const session = await db.staffSession.create({ data: { userId: user.id, ip, userAgent: ua, method: useRecovery ? "PASSWORD+RECOVERY" : "PASSWORD+TOTP" } });
  await createSession(user.id, user.role, { sid: session.id });
  await clearPending2fa();
  await log(true, "OK");
  if (useRecovery) {
    const left = recoveryCodesLeft((await db.user.findUnique({ where: { id: user.id }, select: { totpRecoveryCodes: true } }))?.totpRecoveryCodes ?? null);
    await logActivity(user.phone, "users", "signed in with a recovery code", { target: user.name ?? user.phone, detail: `${left} recovery codes left` });
    return redirectTo(`/admin/account?recovery=${left}`);
  }
  return redirectTo(user.mustChangePassword ? "/admin/account?first=1" : "/admin");
}
