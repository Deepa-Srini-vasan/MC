import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { readPending2fa } from "@/lib/auth/staffSecurity";

export const metadata: Metadata = { title: "Staff login", robots: { index: false } };

const ERRORS: Record<string, string> = {
  "1": "That mobile number and password didn’t work. After 5 wrong tries, sign-in is paused for 15 minutes.",
  locked: "Too many wrong attempts. Sign-in is paused for 15 minutes. An admin can unlock you sooner.",
  inactive: "This staff account has been switched off. Ask an admin to turn it back on.",
  busy: "Too many sign-in attempts from this network. Please wait 15 minutes and try again.",
  expired: "That took a little too long. Please sign in again.",
  code: "That code didn’t work. Check your app and try the newest code.",
  empty: "Enter the code to continue.",
};

export default async function StaffLogin({ searchParams }: { searchParams: Promise<{ error?: string; step?: string; recovery?: string }> }) {
  const { error, step, recovery } = await searchParams;
  const codeStep = step === "code" && !!(await readPending2fa());
  const expired = step === "code" && !codeStep;
  const message = expired ? ERRORS.expired : error ? (ERRORS[error] ?? ERRORS["1"]) : null;
  const useRecovery = recovery === "1";

  return (
    <div className="theme-admin grid min-h-screen place-items-center px-4 py-10" style={{ background: "linear-gradient(160deg, #e2f2d8 0%, #faf7ee 55%, #fff0c4 100%)" }}>
      {codeStep ? (
        <form action="/api/auth/staff/verify" method="post" className="card grid w-full max-w-sm gap-4 p-7" aria-describedby={message ? "login-error" : undefined}>
          <Image src="/brand/nutri-foodzee-logo.webp" alt="Nutri Foodzee" width={150} height={58} className="mx-auto h-auto w-32" priority />
          <div className="text-center">
            <h1 className="text-2xl">Two-step check</h1>
            <p className="text-sm text-ink-soft">
              {useRecovery
                ? "Enter one of the recovery codes you saved when you set up two-step login. Each code works once."
                : "Open your authenticator app and enter the 6-digit code for Nutri Foodzee Admin."}
            </p>
          </div>
          <input type="hidden" name="mode" value={useRecovery ? "recovery" : "totp"} />
          {useRecovery ? (
            <div>
              <label htmlFor="code" className="label">Recovery code</label>
              <input id="code" name="code" className="input tnum tracking-wider" required autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="xxxx-xxxx" maxLength={12} />
            </div>
          ) : (
            <div>
              <label htmlFor="code" className="label">6-digit code</label>
              <input
                id="code" name="code" className="input tnum text-center text-2xl tracking-[0.4em]" required autoFocus
                inputMode="numeric" autoComplete="one-time-code" pattern="\s*\d{3}\s?\d{3}\s*" maxLength={7} placeholder="123456"
              />
            </div>
          )}
          <p id="login-error" role="alert" aria-live="assertive" className="text-sm text-red-700 empty:hidden">{message}</p>
          <button className="btn-primary py-3">Continue</button>
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <Link href={useRecovery ? "/admin/login?step=code" : "/admin/login?step=code&recovery=1"} className="font-semibold text-leaf-700 underline">
              {useRecovery ? "Use my authenticator app" : "Use a recovery code"}
            </Link>
            <Link href="/admin/login" className="text-ink-soft underline">Start again</Link>
          </div>
          {useRecovery && <p className="text-xs text-ink-faint">Lost your phone and your codes? Ask an admin to reset your two-step login.</p>}
        </form>
      ) : (
        <form action="/api/auth/staff" method="post" className="card grid w-full max-w-sm gap-4 p-7" aria-describedby={message ? "login-error" : undefined}>
          <Image src="/brand/nutri-foodzee-logo.webp" alt="Nutri Foodzee" width={150} height={58} className="mx-auto h-auto w-40" priority />
          <div className="text-center">
            <h1 className="text-2xl">Welcome back! <span aria-hidden>👋</span></h1>
            <p className="text-sm text-ink-soft">Sign in to the Nutri Foodzee admin</p>
          </div>
          <div><label htmlFor="sp" className="label">Mobile number</label><input id="sp" name="phone" className="input" inputMode="numeric" required autoComplete="username" /></div>
          <div><label htmlFor="pw" className="label">Password</label><input id="pw" name="password" type="password" className="input" required autoComplete="current-password" /></div>
          <p id="login-error" role="alert" aria-live="assertive" className="text-sm text-red-700 empty:hidden">{message}</p>
          <button className="btn-primary py-3">Sign in</button>
        </form>
      )}
    </div>
  );
}
