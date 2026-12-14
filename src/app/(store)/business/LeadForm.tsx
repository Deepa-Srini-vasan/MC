"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";
import { apiText } from "../account/rich";

const TYPES = ["DISTRIBUTOR", "RETAILER", "CORPORATE_GIFTING", "INSTITUTION"] as const;

export function LeadForm({ states }: { states: string[] }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("sending");
    setError(null);
    const body = Object.fromEntries(new FormData(e.currentTarget).entries());
    try {
      const res = await fetch("/api/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setState("idle"); return setError(apiText(t, j)); }
    } catch {
      setState("idle");
      return setError(t("common.networkError"));
    }
    setState("done");
  }

  if (state === "done") {
    return <div className="card grid content-start gap-2 p-6"><h3 className="text-lg font-bold">{t("b2b.lead.thanks")}</h3><p className="text-ink-soft">{t("b2b.lead.thanksText")}</p></div>;
  }
  return (
    <form onSubmit={submit} className="card grid gap-3 p-5 sm:grid-cols-2">
      <div className="sm:col-span-2"><label htmlFor="l-type" className="label">{t("b2b.lead.iAm")}</label>
        <select id="l-type" name="type" className="input">{TYPES.map((v) => <option key={v} value={v}>{t(`b2b.lead.types.${v}`)}</option>)}</select></div>
      <div><label htmlFor="l-name" className="label">{t("b2b.lead.name")}</label><input id="l-name" name="name" className="input" required autoComplete="name" /></div>
      <div><label htmlFor="l-phone" className="label">{t("b2b.lead.mobile")}</label><input id="l-phone" name="phone" className="input" inputMode="numeric" required autoComplete="tel-national" /></div>
      <div><label htmlFor="l-company" className="label">{t("b2b.lead.company")}</label><input id="l-company" name="company" className="input" required autoComplete="organization" /></div>
      <div><label htmlFor="l-email" className="label">{t("b2b.lead.email")}</label><input id="l-email" name="email" type="email" className="input" autoComplete="email" /></div>
      <div><label htmlFor="l-city" className="label">{t("b2b.lead.city")}</label><input id="l-city" name="city" className="input" required /></div>
      <div><label htmlFor="l-state" className="label">{t("b2b.lead.state")}</label>
        <select id="l-state" name="state" defaultValue="Tamil Nadu" className="input">{states.map((s) => <option key={s}>{s}</option>)}</select></div>
      <div className="sm:col-span-2"><label htmlFor="l-msg" className="label">{t("b2b.lead.message")}</label>
        <textarea id="l-msg" name="message" className="input min-h-20" placeholder={t("b2b.lead.messagePlaceholder")} /></div>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      {error && <p className="text-sm text-red-700 sm:col-span-2" role="alert">{error}</p>}
      <button className="btn-primary justify-self-start sm:col-span-2" disabled={state === "sending"}>{state === "sending" ? t("b2b.lead.sending") : t("b2b.lead.send")}</button>
    </form>
  );
}
