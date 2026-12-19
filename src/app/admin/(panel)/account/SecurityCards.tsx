"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useServerForm } from "@/components/useServerForm";
import { Art3D } from "../dashIcons";
import {
  beginTwoStepSetup, cancelTwoStepSetup, confirmTwoStepSetup, regenerateRecoveryCodes, signOutOtherSessions, turnOffTwoStep, type SetupState,
} from "../../securityActions";

function Msg({ state }: { state?: { error?: string; ok?: string } }) {
  return (
    <div aria-live="polite">
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>}
      {state?.ok && <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>}
    </div>
  );
}

function CodeInput({ id, label, allowRecovery }: { id: string; label: string; allowRecovery?: boolean }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <input
        id={id} name="code" className="input tnum max-w-[220px] tracking-widest" required autoComplete="one-time-code"
        inputMode={allowRecovery ? "text" : "numeric"} maxLength={allowRecovery ? 12 : 7} placeholder={allowRecovery ? "123456 or xxxx-xxxx" : "123456"}
      />
    </div>
  );
}

/** Shows freshly made recovery codes once, with copy and download. */
function RecoveryCodes({ codes, onDone, doneLabel }: { codes: string[]; onDone: () => void; doneLabel: string }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const text = `Nutri Foodzee Admin: two-step login recovery codes\nEach code works once. Keep them somewhere safe.\n\n${codes.join("\n")}\n`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "nutri-foodzee-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="grid gap-3">
      <h3 ref={heading} tabIndex={-1} className="font-bold outline-none">Save your recovery codes</h3>
      <p className="text-sm text-ink-soft">
        If you lose your phone, each of these codes lets you sign in once. This is the only time they’re shown. Download them or write them down and keep them somewhere safe.
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-xl bg-[#f7f2ed] p-4 font-mono text-sm tnum sm:grid-cols-5" aria-label="Recovery codes">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost" onClick={download}>Download .txt</button>
        <button type="button" className="btn-ghost" onClick={copy}>{copied ? "Copied" : "Copy codes"}</button>
      </div>
      <span className="sr-only" aria-live="polite">{copied ? "Codes copied" : ""}</span>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="accent-leaf-700" /> I’ve saved these codes
      </label>
      <button type="button" className="btn-primary justify-self-start" disabled={!saved} onClick={onDone}>{doneLabel}</button>
    </div>
  );
}

function SetupFlow({ setup, onCancel, onDone }: { setup: NonNullable<SetupState>; onCancel: () => void; onDone: () => void }) {
  const [state, onSubmit, pending] = useServerForm(confirmTwoStepSetup);
  if (state?.codes) return <RecoveryCodes codes={state.codes} doneLabel="Done" onDone={onDone} />;
  return (
    <div className="grid gap-4">
      <ol className="grid gap-4 text-sm">
        <li className="grid gap-2">
          <p><b>1.</b> Install an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or Authy.</p>
        </li>
        <li className="grid gap-2">
          <p><b>2.</b> In the app, add an account and scan this QR code.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt="QR code for your authenticator app" width={184} height={184} className="rounded-xl border border-line bg-white p-2" />
          <p className="text-ink-soft">Can’t scan? Choose “enter a setup key” and type this key (time based):</p>
          <code className="w-fit select-all break-all rounded-lg bg-[#f7f2ed] px-3 py-2 font-mono text-base tracking-wider" aria-label="Setup key">{setup.key}</code>
        </li>
      </ol>
      <form onSubmit={onSubmit} className="grid gap-3">
        <CodeInput id="tfa-confirm" label="3. Enter the 6-digit code the app shows" />
        <Msg state={state} />
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={pending}>{pending ? "Checking…" : "Turn on two-step login"}</button>
          <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

function RegenerateForm() {
  const [state, onSubmit, pending] = useServerForm(regenerateRecoveryCodes);
  const [hidden, setHidden] = useState(false);
  const router = useRouter();
  if (state?.codes && !hidden) return <RecoveryCodes codes={state.codes} doneLabel="Done" onDone={() => { setHidden(true); router.refresh(); }} />;
  return (
    <form onSubmit={onSubmit} className="grid gap-3">
      <p className="text-sm text-ink-soft">Makes 10 new recovery codes. Your old ones stop working.</p>
      <CodeInput id="tfa-regen" label="Code from your app" allowRecovery />
      {!hidden && <Msg state={state} />}
      <button className="btn-ghost justify-self-start" disabled={pending}>{pending ? "Making codes…" : "Make new recovery codes"}</button>
    </form>
  );
}

function TurnOffForm() {
  const [state, onSubmit, pending] = useServerForm(turnOffTwoStep);
  return (
    <form onSubmit={onSubmit} className="grid gap-3">
      <p className="text-sm text-ink-soft">Only do this if you’re moving to a new phone (then set it up again straight away).</p>
      <div><label htmlFor="tfa-off-pw" className="label">Your password</label><input id="tfa-off-pw" name="password" type="password" className="input max-w-xs" required autoComplete="current-password" /></div>
      <CodeInput id="tfa-off-code" label="Code from your app (or a recovery code)" allowRecovery />
      <Msg state={state} />
      <button className="btn-ghost justify-self-start text-red-700" disabled={pending}>{pending ? "Turning off…" : "Turn off two-step login"}</button>
    </form>
  );
}

export function TwoStepCard({ enabled, enabledAt, codesLeft, required, autoStart }: { enabled: boolean; enabledAt: string | null; codesLeft: number; required: boolean; autoStart: boolean }) {
  const [setup, setSetup] = useState<SetupState>(undefined);
  const [busy, start] = useTransition();
  const router = useRouter();
  const begin = () => start(async () => setSetup(await beginTwoStepSetup()));
  const startedRef = useRef(false);
  useEffect(() => {
    if (autoStart && !enabled && !startedRef.current) {
      startedRef.current = true;
      begin();
    }
     
  }, [autoStart, enabled]);

  return (
    <section className="card grid scroll-mt-24 gap-4 p-6" aria-labelledby="tfa-h" id="two-step">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="tfa-h" className="flex items-center gap-3 text-lg"><Art3D name="security" className="h-11 w-11" />Two-step login</h2>
        {enabled ? <span className="pill bg-leaf-100 text-leaf-800">On</span> : <span className="pill bg-grain-100 text-grain-700">Off</span>}
      </div>
      {setup?.qr && setup.key ? (
        <SetupFlow setup={setup} onDone={() => { setSetup(undefined); router.replace("/admin/account"); router.refresh(); }} onCancel={() => start(async () => { await cancelTwoStepSetup(); setSetup(undefined); })} />
      ) : enabled ? (
        <>
          <p className="text-sm text-ink-soft">
            When you sign in, we ask for your password and a code from your authenticator app.
            {enabledAt && <> Turned on {new Date(enabledAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}.</>}
            {" "}<b className={codesLeft <= 3 ? "text-red-700" : "text-ink"}>{codesLeft} recovery {codesLeft === 1 ? "code" : "codes"} left.</b>
          </p>
          <details className="rounded-xl border border-line p-3">
            <summary className="cursor-pointer text-sm font-bold">Make new recovery codes</summary>
            <div className="pt-3"><RegenerateForm /></div>
          </details>
          <details className="rounded-xl border border-line p-3">
            <summary className="cursor-pointer text-sm font-bold">Turn off two-step login</summary>
            <div className="pt-3">
              {required && <p className="mb-2 text-sm text-grain-700">Your store requires two-step login for you, so you’ll be asked to set it up again.</p>}
              <TurnOffForm />
            </div>
          </details>
        </>
      ) : (
        <>
          <p className="text-sm text-ink-soft">
            Protect your account even if someone learns your password. After your password, you’ll type a 6-digit code from an app on your phone.
          </p>
          {setup?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{setup.error}</p>}
          <button type="button" className="btn-primary justify-self-start" onClick={begin} disabled={busy}>{busy ? "Getting ready…" : "Set up two-step login"}</button>
        </>
      )}
    </section>
  );
}

export function SignOutOthers() {
  const [state, onSubmit, pending] = useServerForm(signOutOtherSessions);
  return (
    <form onSubmit={onSubmit} className="grid gap-2">
      <Msg state={state} />
      <button className="btn-ghost justify-self-start" disabled={pending}>{pending ? "Signing out…" : "Sign out all other devices"}</button>
    </form>
  );
}
