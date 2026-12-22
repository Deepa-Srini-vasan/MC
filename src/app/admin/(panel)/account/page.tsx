import { ROLE_INFO, needsTwoStepSetup, readSession } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { recoveryCodesLeft } from "@/lib/auth/staffSecurity";
import { pageGuard } from "../guard";
import { Avatar, MyAccountForm, PhotoForm, SectionHead } from "../users/StaffForms";
import { AttemptTable, SessionGrid } from "../users/SecurityLists";
import { SignOutOthers, TwoStepCard } from "./SecurityCards";
import { signOutSession } from "../../securityActions";
import { initialsOf } from "@/lib/auth/profile";
import { ADMIN_ART, Art } from "../Art";
import { Icon } from "../icons";

export const metadata = { title: "My account" };

const LINKS = [
  { href: "#details", label: "Your details" },
  { href: "#emergency", label: "Emergency contact" },
  { href: "#password", label: "Password" },
  { href: "#two-step", label: "Two-step login" },
  { href: "#devices", label: "Signed-in devices" },
  { href: "#attempts", label: "Sign-in history" },
];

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
  const photoUrl = me.avatarFile ? `/api/admin/avatar/${me.avatarFile}` : null;
  const initials = initialsOf(me.name ?? me.phone);
  const role = ROLE_INFO[me.role];
  const locked = me.mustChangePassword;

  // "Account safety" checklist: each item is something the staff member can do on this page.
  const checks = [
    { ok: !locked, label: "Your own password", href: "#password" },
    { ok: me.totpEnabled, label: "Two-step login on", href: "#two-step" },
    { ok: me.totpEnabled && codesLeft > 3, label: me.totpEnabled ? `${codesLeft} recovery codes left` : "Recovery codes saved", href: "#two-step" },
    { ok: !!me.email, label: "Work email added", href: "#details" },
    { ok: !!me.emergencyName && !!me.emergencyPhone, label: "Emergency contact added", href: "#emergency" },
    { ok: !!me.avatarFile, label: "Profile photo", href: "#photo" },
  ];
  const done = checks.filter((c) => c.ok).length;
  const pct = Math.round((done / checks.length) * 100);
  const failed = attempts.filter((a) => !a.ok).length;

  return (
    <div className="grid max-w-6xl gap-6">
      <h1 className="page-title">My account</h1>

      {/* Profile cover: the dashboard's greeting art, with the photo, name, role and quick status. */}
      <section className="card overflow-hidden !p-0" aria-label="Your profile">
        <div className="relative h-28 bg-gradient-to-br from-[#fff7df] to-[#fde7ae] sm:h-36">
          <Art src={ADMIN_ART.greeting} className="absolute inset-0 h-full w-full object-cover object-[78%_55%]" />
        </div>
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3 px-6 pb-6">
          <span className="relative z-10 -mt-12 rounded-full bg-white p-1.5 shadow-[0_10px_24px_-12px_rgba(27,90,10,.6)] sm:-mt-14">
            <Avatar url={photoUrl} initials={initials} size={104} />
          </span>
          <div className="grid w-full min-w-0 gap-1 sm:w-auto sm:flex-1 sm:pt-2">
            <p className="truncate text-2xl font-extrabold text-[#173d0e]">{me.name ?? "Add your name"}</p>
            <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm font-semibold text-ink-soft">
              <span>{me.jobTitle || role?.label}</span>
              <span className="tnum">{me.phone}</span>
              {me.email && <span className="min-w-0 break-all">{me.email}</span>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="pill bg-leaf-100 text-leaf-800">{role?.label ?? me.role}</span>
            {me.totpEnabled
              ? <span className="pill bg-leaf-100 text-leaf-800"><Icon name="shield" className="mr-1 h-3.5 w-3.5" />Two-step on</span>
              : <span className="pill bg-grain-100 text-grain-700"><Icon name="shield" className="mr-1 h-3.5 w-3.5" />Two-step off</span>}
            {!locked && <span className="pill bg-[#eef4fb] text-[#2f5b86]">{sessions.length} signed-in {sessions.length === 1 ? "device" : "devices"}</span>}
          </div>
        </div>
        {role && <p className="border-t border-line bg-[#fbfdf8] px-6 py-3 text-sm text-ink-soft"><b className="text-ink">What you can do:</b> {role.can}.</p>}
      </section>

      {(locked || first) && (
        <p className="rounded-2xl bg-grain-50 px-5 py-4 text-sm font-semibold text-grain-700" role="status">
          Welcome! You signed in with a temporary password. Choose your own password below to continue to the admin panel.
        </p>
      )}
      {required && !locked && (
        <p className="rounded-2xl bg-grain-50 px-5 py-4 text-sm font-semibold text-grain-700" role="status">
          Your store asks everyone in your role to use two-step login. Set it up below to continue to the admin panel.
        </p>
      )}
      {recovery !== undefined && me.totpEnabled && (
        <p className="rounded-2xl bg-grain-50 px-5 py-4 text-sm font-semibold text-grain-700" role="status">
          You signed in with a recovery code. You have {codesLeft} left. If you’ve lost your phone, turn two-step login off and set it up again on your new phone, or make new recovery codes.
        </p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        {!locked && (
          <aside className="grid gap-6">
            {/* Safety checklist with a progress ring, like the dashboard's order-progress card */}
            <section className="card grid gap-4 p-6 !bg-gradient-to-br !from-[#f4faee] !to-[#e0f1d4]" aria-labelledby="safety-h">
              <div className="flex items-center gap-4">
                <div className="relative h-20 w-20 shrink-0">
                  <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90" aria-hidden>
                    <circle cx="40" cy="40" r="32" fill="none" stroke="#ffffff" strokeWidth="9" />
                    <circle cx="40" cy="40" r="32" fill="none" stroke="#2f8f12" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(pct / 100) * 201} 201`} />
                  </svg>
                  <span className="tnum absolute inset-0 grid place-content-center text-lg font-extrabold text-[#1f3318]">{pct}%</span>
                </div>
                <div className="grid gap-0.5">
                  <h2 id="safety-h" className="text-lg">Account safety</h2>
                  <p className="text-sm font-semibold text-[#3e5236]">{done} of {checks.length} done</p>
                </div>
              </div>
              <ul className="grid gap-1.5">
                {checks.map((c) => (
                  <li key={c.label}>
                    <a href={c.href} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm font-semibold text-[#1f3318] hover:bg-white/70">
                      <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${c.ok ? "bg-[#2f8f12] text-white" : "bg-white text-grain-700 ring-1 ring-grain-300"}`} aria-hidden>
                        {c.ok ? <Icon name="check" className="h-3.5 w-3.5" strokeWidth={3} /> : "!"}
                      </span>
                      <span className="flex-1">{c.label}</span>
                      <span className="sr-only">{c.ok ? "done" : "to do"}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>

            <div id="photo" className="scroll-mt-24"><PhotoForm photoUrl={photoUrl} /></div>

            <nav className="card hidden gap-1 p-4 lg:grid" aria-label="On this page">
              <p className="px-3 pb-1 text-xs font-extrabold text-ink-faint">On this page</p>
              {LINKS.map((l) => (
                <a key={l.href} href={l.href} className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-bold text-[#1f3318] hover:bg-[#f1f8ec]">
                  {l.label}<Icon name="chevron" className="h-4 w-4 text-ink-faint" />
                </a>
              ))}
            </nav>
          </aside>
        )}

        <div className={`grid gap-6 ${locked ? "lg:col-span-2 lg:max-w-3xl" : ""}`}>
          <MyAccountForm
            profile={{ name: me.name ?? "", email: me.email ?? "", jobTitle: me.jobTitle ?? "", altPhone: me.altPhone ?? "", emergencyName: me.emergencyName ?? "", emergencyPhone: me.emergencyPhone ?? "" }}
            mustChange={locked}
          />
          {!locked && (
            <>
              <TwoStepCard
                enabled={me.totpEnabled}
                enabledAt={me.totpEnabledAt?.toISOString() ?? null}
                codesLeft={codesLeft}
                required={required || (me.totpEnabled && (await needsTwoStepSetup({ role: me.role, totpEnabled: false })))}
                autoStart={setup2fa === "1"}
              />
            </>
          )}
        </div>
      </div>

      {!locked && (
        <>
          <section id="devices" className="card grid scroll-mt-24 gap-5 p-6" aria-label="Where you’re signed in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SectionHead art="location" title="Where you’re signed in" sub={`${sessions.length} device${sessions.length === 1 ? "" : "s"} in the last 30 days. Don’t recognise one? Sign it out and change your password.`} />
              {sessions.some((s) => s.id !== currentSid) && <SignOutOthers />}
            </div>
            {!currentSid && <p className="text-xs text-ink-faint">This device signed in before sign-ins were listed here, so it isn’t shown.</p>}
            <SessionGrid sessions={sessions} currentSid={currentSid} action={signOutSession} />
          </section>
          <section id="attempts" className="card grid scroll-mt-24 gap-5 p-6" aria-label="Recent sign-in attempts">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SectionHead art="todo" title="Recent sign-in attempts" sub={`Your last ${attempts.length} sign-ins, newest first.`} />
              <div className="flex flex-wrap gap-2">
                <span className="pill bg-leaf-100 text-leaf-800">{attempts.length - failed} successful</span>
                <span className={`pill ${failed ? "bg-red-100 text-red-800" : "bg-[#f1f3ee] text-ink-soft"}`}>{failed} failed</span>
              </div>
            </div>
            <AttemptTable attempts={attempts} />
          </section>
        </>
      )}
    </div>
  );
}
