import { ROLE_INFO, needsTwoStepSetup, readSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { recoveryCodesLeft } from "@/lib/staffSecurity";
import { pageGuard } from "../guard";
import { MyAccountForm, PhotoForm } from "../users/StaffForms";
import { AttemptTable, SessionList } from "../users/SecurityLists";
import { SignOutOthers, TwoStepCard } from "./SecurityCards";
import { signOutSession } from "../../securityActions";
import { initialsOf } from "@/lib/profile";

export const metadata = { title: "My account" };

export default async function MyAccount({ searchParams }: { searchParams: Promise<{ first?: string; setup2fa?: string; recovery?: string }> }) {
  const me = await pageGuard("account");
  const { first, setup2fa, recovery } = await searchParams;
  const [session, required, sessions, attempts] = await Promise.all([
    readSession(),
    needsTwoStepSetup(me),
    db.staffSession.findMany({
      where: { userId: me.id, revokedAt: null, createdAt: { gt: new Date(Date.now() - 30 * 86_400_000) } },
      orderBy: { lastSeenAt: "desc" },
      take: 30,
    }),
    db.staffLoginAttempt.findMany({ where: { OR: [{ userId: me.id }, { phone: me.phone }] }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const currentSid = session?.sid;
  const codesLeft = recoveryCodesLeft(me.totpRecoveryCodes);
  return (
    <div className="grid max-w-xl gap-5">
      <div className="grid gap-1">
        <h1 className="text-2xl font-bold">My account</h1>
        <p className="text-sm text-ink-soft">Signed in as <span className="tnum font-semibold">{me.phone}</span> · {ROLE_INFO[me.role]?.label}</p>
      </div>
      {(me.mustChangePassword || first) && (
        <p className="rounded-lg bg-grain-50 px-4 py-3 text-sm text-grain-700">
          Welcome! You signed in with a temporary password. Choose your own password to continue to the admin panel.
        </p>
      )}
      {required && !me.mustChangePassword && (
        <p className="rounded-lg bg-grain-50 px-4 py-3 text-sm text-grain-700" role="status">
          Your store asks everyone in your role to use two-step login. Set it up below to continue to the admin panel.
        </p>
      )}
      {recovery !== undefined && me.totpEnabled && (
        <p className="rounded-lg bg-grain-50 px-4 py-3 text-sm text-grain-700" role="status">
          You signed in with a recovery code. You have {codesLeft} left. If you’ve lost your phone, turn two-step login off and set it up again on your new phone, or make new recovery codes.
        </p>
      )}
      {!me.mustChangePassword && <PhotoForm photoUrl={me.avatarFile ? `/api/admin/avatar/${me.avatarFile}` : null} initials={initialsOf(me.name ?? me.phone)} />}
      <MyAccountForm
        profile={{ name: me.name ?? "", email: me.email ?? "", jobTitle: me.jobTitle ?? "", altPhone: me.altPhone ?? "", emergencyName: me.emergencyName ?? "", emergencyPhone: me.emergencyPhone ?? "" }}
        mustChange={me.mustChangePassword}
      />
      {!me.mustChangePassword && (
        <>
          <TwoStepCard
            enabled={me.totpEnabled}
            enabledAt={me.totpEnabledAt?.toISOString() ?? null}
            codesLeft={codesLeft}
            required={required || (me.totpEnabled && (await needsTwoStepSetup({ role: me.role, totpEnabled: false })))}
            autoStart={setup2fa === "1"}
          />
          <section className="card grid gap-3 p-5" aria-labelledby="sess-h">
            <h2 id="sess-h" className="font-bold">Where you’re signed in</h2>
            {!currentSid && <p className="text-xs text-ink-faint">This device signed in before sign-ins were listed here, so it isn’t shown.</p>}
            <SessionList sessions={sessions} currentSid={currentSid} action={signOutSession} />
            {sessions.some((s) => s.id !== currentSid) && <SignOutOthers />}
            <p className="text-xs text-ink-faint">Don’t recognise a device? Sign it out and change your password.</p>
          </section>
          <section className="card grid gap-3 p-5" aria-labelledby="att-h">
            <h2 id="att-h" className="font-bold">Recent sign-in attempts</h2>
            <AttemptTable attempts={attempts} />
          </section>
        </>
      )}
    </div>
  );
}
