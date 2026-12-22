"use client";

import { useServerForm } from "@/components/useServerForm";
import { useT } from "@/i18n/client";
import { PUBLIC_REQUEST_TYPES } from "@/lib/core/privacyRules";
import { submitPrivacyRequest } from "./actions";

export function RequestForm() {
  const t = useT();
  const [state, onSubmit, pending] = useServerForm(submitPrivacyRequest);
  if (state?.ok) return <p className="rounded-2xl bg-leaf-50 px-4 py-3 font-semibold text-leaf-800" role="status">{state.ok}</p>;
  return (
    <form onSubmit={onSubmit} method="post" className="card grid gap-4 p-5 sm:p-6">
      <fieldset className="grid gap-2">
        <legend className="label">{t("privacy.publicForm.type")}</legend>
        {PUBLIC_REQUEST_TYPES.map((k, i) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <input type="radio" name="type" value={k} defaultChecked={i === 0} className="accent-leaf-700" />
            {t(`privacy.publicForm.types.${k}`)}
          </label>
        ))}
      </fieldset>
      <div><label htmlFor="pq-name" className="label">{t("privacy.publicForm.name")}</label><input id="pq-name" name="name" required minLength={2} maxLength={80} autoComplete="name" className="input" /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="pq-phone" className="label">{t("privacy.publicForm.phone")}</label><input id="pq-phone" name="phone" inputMode="tel" maxLength={14} autoComplete="tel" className="input tnum" aria-describedby="pq-hint" /></div>
        <div><label htmlFor="pq-email" className="label">{t("privacy.publicForm.email")}</label><input id="pq-email" name="email" type="email" maxLength={120} autoComplete="email" className="input" aria-describedby="pq-hint" /></div>
      </div>
      <p id="pq-hint" className="-mt-2 text-xs text-ink-soft">{t("privacy.publicForm.contactHint")}</p>
      {/* Honeypot: hidden from people and screen readers; bots fill it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor="pq-website">Website</label>
        <input id="pq-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <div><label htmlFor="pq-msg" className="label">{t("privacy.publicForm.message")}</label><textarea id="pq-msg" name="message" rows={5} required minLength={10} maxLength={2000} className="input" /></div>
      {state?.error && <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{state.error}</p>}
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? t("privacy.publicForm.sending") : t("privacy.publicForm.send")}</button>
    </form>
  );
}
