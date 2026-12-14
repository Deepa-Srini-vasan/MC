"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";
import { apiText } from "@/components/cartText";

const post = (url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);

/** Profile → Sign-in & security: turn on, change or turn off email + password login (mobile code login always stays). */
export function EmailLogin({ loginEmail, email }: { loginEmail: string | null; email: string | null }) {
  const t = useT();
  const [current, setCurrent] = useState(loginEmail);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(loginEmail ?? email ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await post("/api/account/password", { email: value, password });
    const j = await res?.json().catch(() => null);
    setBusy(false);
    setPassword("");
    if (!res) return setError(t("common.networkError"));
    if (!res.ok) return setError(apiText(t, j));
    setCurrent(j.email);
    setOpen(false);
    setDone(t("account.security.emailOn", { email: j.email }));
  }

  async function turnOff() {
    if (!confirm(t("account.security.emailOffConfirm"))) return;
    setBusy(true);
    const res = await post("/api/account/password", { off: true });
    setBusy(false);
    if (!res?.ok) return setError(t("common.networkError"));
    setCurrent(null);
    setDone(t("account.security.emailOff"));
  }

  return (
    <div className="grid gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="label mb-0">{t("account.security.emailLogin")}</p>
          <p className="text-sm">{current ? <b>{current}</b> : <span className="text-ink-soft">{t("account.security.emailNotSet")}</span>}</p>
        </div>
        {!open && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost" onClick={() => { setOpen(true); setDone(null); setError(null); }}>
              {current ? t("account.security.emailChange") : t("account.security.emailTurnOn")}
            </button>
            {current && <button type="button" className="btn-ghost" disabled={busy} onClick={turnOff}>{t("account.security.emailTurnOff")}</button>}
          </div>
        )}
      </div>
      {done && <p role="status" className="rounded-[3px] bg-leaf-50 px-3 py-2 text-sm text-leaf-800">{done}</p>}
      {open && (
        <form onSubmit={save} className="grid max-w-sm gap-3" noValidate>
          <label htmlFor="se" className="label">{t("auth.emailLabel")}</label>
          <input id="se" type="email" autoComplete="username" value={value} onChange={(e) => setValue(e.target.value)} className="input" autoFocus />
          <label htmlFor="sp" className="label">{t("account.security.newPassword")}</label>
          <input id="sp" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="input" aria-describedby="sp-help" />
          <p id="sp-help" className="text-xs text-ink-faint">{t("account.security.passwordHelp")}</p>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy || !value.includes("@") || password.length < 8}>{busy ? t("auth.saving") : t("account.security.emailSave")}</button>
            <button type="button" className="btn-ghost" onClick={() => { setOpen(false); setError(null); setPassword(""); }}>{t("common.cancel")}</button>
          </div>
        </form>
      )}
    </div>
  );
}
