"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { apiText, rich } from "./cartText";
import { OTP, cleanPhoneInput, maskPhone, mmss, type OtpChannel } from "@/lib/auth/otpRules";

type Step = "phone" | "code" | "name" | "email";

/** Counts down once a second from `from` (seconds); restarts when `key` changes. */
function useCountdown(from: number, key: number) {
  const [left, setLeft] = useState(from);
  useEffect(() => {
    setLeft(from);
    if (from <= 0) return;
    const end = Date.now() + from * 1000;
    const id = setInterval(() => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(s);
      if (!s) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [from, key]);
  return left;
}

const post = (url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);

/**
 * Customer sign-in by mobile number and a one-time code (SMS, or WhatsApp when it's set up).
 * New customers are asked their name afterwards (they can skip). Used on /login, checkout, gift cards,
 * subscriptions and business sign-up.
 */
export function OtpLogin({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<Step>("phone");
  const [channel, setChannel] = useState<OtpChannel>("SMS");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [whatsapp, setWhatsapp] = useState(false);
  const [offers, setOffers] = useState(false);
  const [timers, setTimers] = useState({ resend: 0, expires: 0, n: 0 });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [forgot, setForgot] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const resendLeft = useCountdown(timers.resend, timers.n);
  const expiresLeft = useCountdown(timers.expires, timers.n);

  // Offer WhatsApp only when the store has it set up.
  useEffect(() => {
    fetch("/api/auth/otp/send").then((r) => r.json()).then((j) => setWhatsapp(!!j?.whatsapp)).catch(() => {});
  }, []);

  async function send(via: OtpChannel, e?: React.FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await post("/api/auth/otp/send", { phone, channel: via });
    const j = await res?.json().catch(() => null);
    setBusy(false);
    if (!res) return setError(t("common.networkError"));
    if (!res.ok) {
      // Asked again too soon: show the wait on the resend button rather than as an error.
      if (j?.code === "otp_wait" && step === "code" && j.retryAfter) return setTimers((x) => ({ ...x, resend: j.retryAfter, n: x.n + 1 }));
      return setError(apiText(t, j));
    }
    setChannel(via);
    setDevCode(j?.devCode ?? null);
    setCode("");
    setTimers((x) => ({ resend: j?.resendIn ?? OTP.resendAfterS, expires: j?.expiresIn ?? OTP.ttlMs / 1000, n: x.n + 1 }));
    setStep("code");
    setTimeout(() => codeRef.current?.focus(), 0);
  }

  async function verify(value = code) {
    if (busy || value.length !== OTP.length) return;
    setBusy(true);
    setError(null);
    const res = await post("/api/auth/otp/verify", { phone, code: value, whatsappOffers: offers });
    const j = await res?.json().catch(() => null);
    setBusy(false);
    if (!res) return setError(t("common.networkError"));
    if (!res.ok) {
      setCode("");
      codeRef.current?.focus();
      return setError(apiText(t, j));
    }
    window.dispatchEvent(new Event("nfz:login"));
    if (j?.needsName) return setStep("name");
    onDone();
  }

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    if (newPassword && !email.includes("@")) { setBusy(false); return setError(t("auth.passwordNeedsEmail")); }
    const res = await post("/api/auth/name", { name, email });
    const j = await res?.json().catch(() => null);
    if (!res) { setBusy(false); return setError(t("common.networkError")); }
    if (!res.ok) { setBusy(false); return setError(apiText(t, j)); }
    if (newPassword) {
      // Turn on email + password login straight away (the mobile code just proved who they are).
      const pr = await post("/api/account/password", { email, password: newPassword });
      const pj = await pr?.json().catch(() => null);
      if (!pr) { setBusy(false); return setError(t("common.networkError")); }
      if (!pr.ok) { setBusy(false); return setError(apiText(t, pj)); }
    }
    setBusy(false);
    onDone();
  }

  async function passwordLogin(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await post("/api/auth/password", { email: loginEmail, password });
    const j = await res?.json().catch(() => null);
    setBusy(false);
    if (!res) return setError(t("common.networkError"));
    if (!res.ok) { setPassword(""); return setError(apiText(t, j)); }
    window.dispatchEvent(new Event("nfz:login"));
    onDone();
  }

  const Err = () => (error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null);
  // Two ways in, side by side: mobile code or email + password.
  const Tabs = () => (
    <div role="tablist" aria-label={t("auth.title")} className="grid grid-cols-2 gap-1 rounded-2xl bg-leaf-50 p-1 ring-1 ring-leaf-100">
      {(["phone", "email"] as const).map((k) => (
        <button key={k} type="button" role="tab" aria-selected={step === k}
          onClick={() => { setStep(k); setError(null); setForgot(false); }}
          className={`rounded-xl px-3 py-2.5 text-sm font-bold transition ${step === k ? "bg-white text-leaf-800 shadow-sm" : "text-ink-soft hover:text-ink"}`}>
          {t(k === "phone" ? "auth.tabMobile" : "auth.tabEmail")}
        </button>
      ))}
    </div>
  );

  if (step === "phone") {
    return (
      <form onSubmit={(e) => send("SMS", e)} className="grid gap-3" noValidate>
        <Tabs />
        {forgot && <p role="status" className="rounded-2xl bg-grain-50 px-3 py-2 text-sm text-grain-700 ring-1 ring-grain-100">{t("auth.forgotNote")}</p>}
        <label htmlFor="ph" className="label">{t("auth.mobile")}</label>
        <div className="flex">
          <span className="grid place-items-center rounded-l-[3px] border border-r-0 border-line bg-leaf-50 px-3 text-sm" aria-hidden>+91</span>
          <input id="ph" type="tel" inputMode="numeric" autoComplete="tel-national" value={phone} aria-describedby="ph-help"
            onChange={(e) => setPhone(cleanPhoneInput(e.target.value))} className="input !rounded-l-none tnum" placeholder={t("auth.mobilePlaceholder")} required autoFocus />
        </div>
        <Err />
        <button className="btn-primary py-3" disabled={busy || phone.length !== 10}>{busy ? t("auth.sending") : t("auth.sendOtp")}</button>
        {whatsapp && (
          <button type="button" className="btn-ghost py-3" disabled={busy || phone.length !== 10} onClick={() => send("WHATSAPP")}>
            <WhatsAppIcon /> {t("auth.sendWhatsapp")}
          </button>
        )}
        <p id="ph-help" className="text-xs text-ink-faint">{t("auth.smsNote")}</p>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-leaf-700" checked={offers} onChange={(e) => setOffers(e.target.checked)} />
          <span>{t("auth.whatsappOffers")}</span>
        </label>
        <p className="text-xs text-ink-faint">
          {rich(t("auth.consent"), {
            terms: <Link href="/policies/terms" className="underline hover:text-leaf-700" target="_blank">{t("auth.terms")}</Link>,
            privacy: <Link href="/policies/privacy" className="underline hover:text-leaf-700" target="_blank">{t("auth.privacy")}</Link>,
          })}
        </p>
      </form>
    );
  }

  if (step === "email") {
    return (
      <form onSubmit={passwordLogin} className="grid gap-3" noValidate>
        <Tabs />
        <label htmlFor="le" className="label">{t("auth.emailLabel")}</label>
        <input id="le" type="email" autoComplete="username" value={loginEmail} onChange={(e) => setLoginEmail(e.target.value)} className="input" required autoFocus />
        <label htmlFor="lp" className="label">{t("auth.passwordLabel")}</label>
        <input id="lp" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="input" required />
        <button type="button" className="justify-self-end text-sm font-semibold text-leaf-700 hover:underline" onClick={() => { setStep("phone"); setError(null); setForgot(true); }}>{t("auth.forgotPassword")}</button>
        <Err />
        <button className="btn-primary py-3" disabled={busy || !loginEmail.includes("@") || !password}>{busy ? t("auth.checking") : t("auth.logIn")}</button>
        <p className="text-xs text-ink-faint">{t("auth.emailNewHere")}</p>
      </form>
    );
  }

  if (step === "code") {
    const expired = expiresLeft <= 0;
    return (
      <form onSubmit={(e) => { e.preventDefault(); verify(); }} className="grid gap-3" noValidate>
        <p className="text-sm text-ink-soft">
          {rich(t(channel === "WHATSAPP" ? "auth.sentWhatsapp" : "auth.sentSms"), { phone: <b className="tnum text-ink">+91 {maskPhone(phone)}</b> })}{" "}
          <button type="button" className="text-leaf-700 underline" onClick={() => { setStep("phone"); setCode(""); setError(null); }}>{t("auth.changeNumber")}</button>
        </p>
        <label htmlFor="otp" className="label">{t("auth.codeLabel")}</label>
        <input id="otp" ref={codeRef} inputMode="numeric" autoComplete="one-time-code" maxLength={OTP.length} value={code} disabled={busy}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "").slice(0, OTP.length);
            setCode(v);
            // Filled in (typed, pasted or autofilled from the SMS): check straight away.
            if (v.length === OTP.length) verify(v);
          }}
          className="input tnum text-center text-xl tracking-[.5em]" required autoFocus aria-describedby="otp-exp" />
        <p id="otp-exp" className={`text-xs ${expired ? "text-red-700" : "text-ink-faint"}`} aria-live="polite">
          {expired ? t("auth.expired") : t("auth.expiresIn", { time: mmss(expiresLeft) })}
        </p>
        {devCode && <p className="rounded-[3px] bg-grain-50 px-3 py-2 text-xs text-grain-700">{rich(t("auth.devCode"), { code: <b className="tnum">{devCode}</b> })}</p>}
        <Err />
        <button className="btn-primary py-3" disabled={busy || code.length !== OTP.length || expired}>{busy ? t("auth.checking") : t("auth.verify")}</button>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          {resendLeft > 0 ? (
            <span className="text-ink-faint" aria-live="polite">{t("auth.resendIn", { time: mmss(resendLeft) })}</span>
          ) : (
            <button type="button" className="text-leaf-700 underline" onClick={() => send(channel)} disabled={busy}>{t("auth.resend")}</button>
          )}
          {whatsapp && resendLeft <= 0 && (
            <button type="button" className="text-leaf-700 underline" onClick={() => send(channel === "SMS" ? "WHATSAPP" : "SMS")} disabled={busy}>
              {t(channel === "SMS" ? "auth.tryWhatsapp" : "auth.trySms")}
            </button>
          )}
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={saveName} className="grid gap-3">
      <div className="grid gap-1">
        <p className="font-display text-xl font-semibold">{t("auth.welcomeTitle")}</p>
        <p className="text-sm text-ink-soft">{t("auth.welcomeText")}</p>
      </div>
      <label htmlFor="nm" className="label">{t("auth.nameLabel")}</label>
      <input id="nm" className="input" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
      <label htmlFor="em" className="label">{t("auth.emailLabel")} <span className="font-normal normal-case tracking-normal text-ink-faint">({t("auth.optional")})</span></label>
      <input id="em" type="email" className="input" autoComplete="email" maxLength={120} value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby="em-help" />
      <p id="em-help" className="text-xs text-ink-faint">{t("auth.emailHelp")}</p>
      <label htmlFor="np" className="label">{t("auth.createPassword")} <span className="font-normal normal-case tracking-normal text-ink-faint">({t("auth.optional")})</span></label>
      <input id="np" type="password" className="input" autoComplete="new-password" maxLength={128} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} aria-describedby="np-help" />
      <p id="np-help" className="text-xs text-ink-faint">{t("auth.createPasswordHelp")}</p>
      <Err />
      <button className="btn-primary py-3" disabled={busy || name.trim().length < 2}>{busy ? t("auth.saving") : t("auth.continue")}</button>
      <button type="button" className="text-sm text-ink-soft underline" onClick={onDone} disabled={busy}>{t("auth.skip")}</button>
    </form>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden>
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
    </svg>
  );
}
