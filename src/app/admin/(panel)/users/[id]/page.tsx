import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/core/db";
import { isStaff, ROLE_INFO, STAFF_ROLES } from "@/lib/auth/auth";
import { pageGuard } from "../../guard";
import { EditStaffForm, ResetPasswordForm } from "../StaffForms";
import { setStaffActive, unlockStaff } from "../../../staffActions";
import { adminResetTwoStep, adminSignOutEverywhere } from "../../../securityActions";
import { recoveryCodesLeft } from "@/lib/auth/staffSecurity";
import { AttemptTable, SessionList } from "../SecurityLists";
import { ConfirmButton } from "../SecurityForms";

export default async function StaffDetail({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("users");
  const { id } = await params;
  const u = await db.user.findUnique({ where: { id } });
  if (!u || !isStaff(u.role)) notFound();
  const creator = u.createdById ? await db.user.findUnique({ where: { id: u.createdById }, select: { name: true, phone: true } }) : null;
  const roles = STAFF_ROLES.map((r) => ({ value: r, ...ROLE_INFO[r] }));
  const isSelf = u.id === me.id;
  const locked = u.lockedUntil && u.lockedUntil > new Date();
  const [sessions, attempts] = await Promise.all([
    db.staffSession.findMany({ where: { userId: u.id, revokedAt: null, createdAt: { gt: new Date(Date.now() - 30 * 86_400_000) } }, orderBy: { lastSeenAt: "desc" }, take: 30 }),
    db.staffLoginAttempt.findMany({ where: { OR: [{ userId: u.id }, { phone: u.phone }] }, orderBy: { createdAt: "desc" }, take: 10 }),
  ]);
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/admin/users" className="text-sm text-ink-soft hover:underline">← Staff & roles</Link>
        <h1 className="page-title">{u.name ?? u.phone}{isSelf && <span className="ml-2 text-base font-normal text-ink-faint">(you)</span>}</h1>
        <p className="text-sm text-ink-soft">
          Signs in with <span className="tnum font-semibold">{u.phone}</span> · {u.staffActive ? "Active" : "Switched off"} · last sign-in {u.lastLoginAt ? u.lastLoginAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "never"}
          {creator && <> · added by {creator.name ?? creator.phone} on {u.createdAt.toLocaleDateString("en-IN")}</>}
        </p>
      </div>
      {locked && (
        <form action={unlockStaff} className="card flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-red-600 p-4 text-sm">
          <input type="hidden" name="id" value={u.id} />
          <span>Locked after too many wrong passwords or codes, until {u.lockedUntil!.toLocaleTimeString("en-IN", { timeStyle: "short" })}.</span>
          <button className="btn-ghost py-1.5">Unlock now</button>
        </form>
      )}
      <section className="card grid gap-2 p-5 text-sm sm:grid-cols-2">
        <div><span className="label">Alternate mobile</span><p className="tnum">{u.altPhone ?? "—"}</p></div>
        <div><span className="label">Emergency contact</span><p>{u.emergencyName ? <>{u.emergencyName} · <span className="tnum">{u.emergencyPhone}</span></> : "—"}</p></div>
        <p className="text-xs text-ink-faint sm:col-span-2">Staff fill these in themselves from My account.</p>
      </section>
      <section className="card grid gap-3 p-5" aria-labelledby="tfa-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="tfa-h" className="font-bold">Two-step login</h2>
          {u.totpEnabled ? <span className="pill bg-leaf-100 text-leaf-800">On</span> : <span className="pill bg-line text-ink-soft">Off</span>}
        </div>
        <p className="text-sm text-ink-soft">
          {u.totpEnabled
            ? <>Turned on {u.totpEnabledAt?.toLocaleDateString("en-IN", { dateStyle: "medium" }) ?? ""} · {recoveryCodesLeft(u.totpRecoveryCodes)} recovery {recoveryCodesLeft(u.totpRecoveryCodes) === 1 ? "code" : "codes"} left.</>
            : isSelf ? "Set it up from My account." : "They can set it up from My account."}
        </p>
        {u.totpEnabled && !isSelf && (
          <form action={adminResetTwoStep} className="grid gap-2">
            <input type="hidden" name="id" value={u.id} />
            <p className="text-xs text-ink-faint">For a lost or changed phone. Turns it off, signs them out everywhere and sends them a WhatsApp message. They can sign in with their password and set it up again.</p>
            <ConfirmButton label="Reset two-step login" confirm={`Reset two-step login for ${u.name ?? u.phone}? They'll be signed out everywhere.`} className="btn-ghost justify-self-start text-red-700" />
          </form>
        )}
      </section>
      <section className="card grid gap-3 p-5" aria-labelledby="sess-h">
        <h2 id="sess-h" className="font-bold">Where they’re signed in</h2>
        <SessionList sessions={sessions} />
        {!isSelf && (
          <form action={adminSignOutEverywhere}>
            <input type="hidden" name="id" value={u.id} />
            <ConfirmButton label="Sign out everywhere" confirm={`Sign ${u.name ?? u.phone} out on every device?`} />
          </form>
        )}
        <h3 className="mt-2 font-bold">Recent sign-in attempts</h3>
        <AttemptTable attempts={attempts} />
      </section>
      <EditStaffForm roles={roles} user={{ id: u.id, name: u.name ?? "", email: u.email ?? "", role: u.role, jobTitle: u.jobTitle ?? "" }} isSelf={isSelf} />
      {isSelf ? (
        <p className="card p-5 text-sm">To change your own password, go to <Link href="/admin/account" className="font-semibold text-leaf-700 underline">My account</Link>.</p>
      ) : (
        <>
          <ResetPasswordForm id={u.id} />
          <form action={setStaffActive} className="card grid gap-2 p-5">
            <h2 className="font-bold">{u.staffActive ? "Switch off access" : "Turn access back on"}</h2>
            <p className="text-sm text-ink-soft">
              {u.staffActive
                ? "Use this when someone leaves. They're signed out straight away and can't sign in again. Their order history and notes stay."
                : "They'll be able to sign in again with their existing password."}
            </p>
            <input type="hidden" name="id" value={u.id} />
            <input type="hidden" name="active" value={u.staffActive ? "0" : "1"} />
            <button className={`justify-self-start ${u.staffActive ? "btn-ghost text-red-700" : "btn-primary"}`}>{u.staffActive ? "Switch off access" : "Turn on access"}</button>
          </form>
        </>
      )}
    </div>
  );
}
