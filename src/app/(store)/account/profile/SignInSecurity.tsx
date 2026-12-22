"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { apiText, rich } from "@/components/cartText";
import { OTP, cleanPhoneInput, maskPhone, mmss } from "@/lib/auth/otpRules";
import { EmailLogin } from "./EmailLogin";

const post = (url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);

/** Profile → Sign-in & security: change the mobile number (confirmed by a code to the new one) and log out everywhere. */
export function SignInSecurity({ phone, loginEmail = null, email = null }: { phone: string; loginEmail?: string | null; email?: string | null }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [next, setNext] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    const res = await post("/api/account/phone/send", { phone: next });
    const j = await res?.json().catch(() => null);
    setBusy(false);
    if (!res) return setError(t("common.networkError"));
    if (!res.ok) {
      if (j?.retryAfter) setWait(j.retryAfter);
      return setError(apiText(t, j));
    }
    setDevCode(j?.devCode ?? null);
    setWait(j?.resendIn ?? OTP.resendAfterS);
    setStep("code");
    setTimeout(() => codeRef.current?.focus(), 0);
  }

  async function verify(value = code) {
    if (busy || value.length !== OTP.length) return;
    setBusy(true);
    setError(null);
    const res = await post("/api/account/phone/verify", { phone: next, code: value });
    const j = await res?.json().catch(() => null);
    setBusy(false);
    if (!res) return setError(t("common.networkError"));
    if (!res.ok) { setCode(""); return setError(apiText(t, j)); }
    setDone(t("account.security.changed", { phone: `+91 ${maskPhone(next)}` }));
    setOpen(false);
    setStep("phone");
    setNext("");
    setCode("");
    router.refresh();
  }

  return (
    <section aria-labelledby="sec-h" className="card grid gap-5 p-5 sm:p-6">
      <div className="grid gap-1">
        <h2 id="sec-h" className="text-xl font-semibold">{t("account.security.title")}</h2>
        <p className="text-sm text-ink-soft">{t("account.security.intro")}</p>
      </div>

      <div className="grid gap-3 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="label mb-0">{t("account.security.mobile")}</p>
            <p className="tnum font-semibold">+91 {phone}</p>
          </div>
          {!open && <button type="button" className="btn-ghost" onClick={() => { setOpen(true); setDone(null); setError(null); }}>{t("account.security.change")}</button>}
        </div>
        {done && <p role="status" className="rounded-[3px] bg-leaf-50 px-3 py-2 text-sm text-leaf-800">{done}</p>}
        {open && step === "phone" && (
          <form onSubmit={send} className="grid max-w-sm gap-3" noValidate>
            <label htmlFor="np" className="label">{t("account.security.newNumber")}</label>
            <div className="flex">
              <span className="grid place-items-center rounded-l-[3px] border border-r-0 border-line bg-leaf-50 px-3 text-sm" aria-hidden>+91</span>
              <input id="np" type="tel" inputMode="numeric" autoComplete="tel-national" value={next} onChange={(e) => setNext(cleanPhoneInput(e.target.value))}
                className="input !rounded-l-none tnum" placeholder={t("auth.mobilePlaceholder")} autoFocus />
            </div>
            <p className="text-xs text-ink-faint">{t("account.security.changeHelp")}</p>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={busy || next.length !== 10 || wait > 0}>{wait > 0 ? t("auth.resendIn", { time: mmss(wait) }) : busy ? t("auth.sending") : t("account.security.sendCode")}</button>
              <button type="button" className="btn-ghost" onClick={() => { setOpen(false); setError(null); }}>{t("common.cancel")}</button>
            </div>
          </form>
        )}
        {open && step === "code" && (
          <form onSubmit={(e) => { e.preventDefault(); verify(); }} className="grid max-w-sm gap-3" noValidate>
            <p className="text-sm text-ink-soft">{rich(t("auth.sentSms"), { phone: <b className="tnum text-ink">+91 {maskPhone(next)}</b> })}</p>
            <label htmlFor="nc" className="label">{t("auth.codeLabel")}</label>
            <input id="nc" ref={codeRef} inputMode="numeric" autoComplete="one-time-code" maxLength={OTP.length} value={code} disabled={busy}
              onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, OTP.length); setCode(v); if (v.length === OTP.length) verify(v); }}
              className="input tnum text-center text-xl tracking-[.5em]" />
            {devCode && <p className="rounded-[3px] bg-grain-50 px-3 py-2 text-xs text-grain-700">{rich(t("auth.devCode"), { code: <b className="tnum">{devCode}</b> })}</p>}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <button className="btn-primary" disabled={busy || code.length !== OTP.length}>{busy ? t("auth.checking") : t("account.security.confirm")}</button>
              {wait > 0 ? <span className="text-ink-faint">{t("auth.resendIn", { time: mmss(wait) })}</span>
                : <button type="button" className="text-leaf-700 underline" onClick={() => send()} disabled={busy}>{t("auth.resend")}</button>}
              <button type="button" className="text-leaf-700 underline" onClick={() => { setStep("phone"); setCode(""); setError(null); }}>{t("auth.changeNumber")}</button>
            </div>
          </form>
        )}
      </div>

      <EmailLogin loginEmail={loginEmail} email={email} />

      <form action="/api/auth/logout" method="post" className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4"
        onSubmit={(e) => { if (!confirm(t("account.security.everywhereConfirm"))) e.preventDefault(); }}>
        <input type="hidden" name="everywhere" value="1" />
        <div className="grid gap-0.5">
          <p className="font-semibold">{t("account.security.everywhere")}</p>
          <p className="text-sm text-ink-soft">{t("account.security.everywhereHelp")}</p>
        </div>
        <button className="btn-ghost">{t("account.security.everywhereButton")}</button>
      </form>
    </section>
  );
}
