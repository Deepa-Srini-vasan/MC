"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { OtpLogin } from "@/components/OtpLogin";
import { useT } from "@/i18n/client";
import { apiText } from "../../account/rich";

type Props = { loggedIn: boolean; tiers: { value: string; label: string }[]; defaults: { contactName: string; email: string } };

export function RegisterClient({ loggedIn, tiers, defaults }: Props) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loggedIn) {
    return (
      <div className="card grid max-w-sm gap-4 p-6">
        <h2 className="font-bold">{t("b2b.register.step1")}</h2>
        <OtpLogin onDone={() => router.refresh()} />
      </div>
    );
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = Object.fromEntries(new FormData(e.currentTarget).entries());
    const res = await fetch("/api/b2b/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : null;
    setBusy(false);
    if (!res) return setError(t("common.networkError"));
    if (!res.ok) return setError(apiText(t, j));
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="card grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
      <div className="sm:col-span-2"><label htmlFor="b-name" className="label">{t("b2b.register.businessName")}</label><input id="b-name" name="businessName" className="input" required autoComplete="organization" /></div>
      <div><label htmlFor="b-gst" className="label">GSTIN</label><input id="b-gst" name="gstin" className="input font-mono uppercase" required maxLength={15} placeholder="33ABCDE1234F1Z5" /></div>
      <div><label htmlFor="b-fssai" className="label">{t("b2b.register.fssai")}</label><input id="b-fssai" name="fssaiNo" className="input font-mono" inputMode="numeric" maxLength={14} /></div>
      <div className="sm:col-span-2"><label htmlFor="b-tier" className="label">{t("b2b.register.businessType")}</label>
        <select id="b-tier" name="tier" className="input">{tiers.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></div>
      <div><label htmlFor="b-contact" className="label">{t("b2b.register.contact")}</label><input id="b-contact" name="contactName" defaultValue={defaults.contactName} className="input" required autoComplete="name" /></div>
      <div><label htmlFor="b-email" className="label">{t("b2b.register.email")}</label><input id="b-email" name="email" type="email" defaultValue={defaults.email} className="input" required autoComplete="email" /></div>
      <div className="sm:col-span-2"><label htmlFor="b-l1" className="label">{t("b2b.register.address")}</label><input id="b-l1" name="line1" className="input" required autoComplete="address-line1" /></div>
      <div className="sm:col-span-2"><label htmlFor="b-l2" className="label">{t("b2b.register.line2")}</label><input id="b-l2" name="line2" className="input" autoComplete="address-line2" /></div>
      <div><label htmlFor="b-city" className="label">{t("b2b.register.city")}</label><input id="b-city" name="city" className="input" required autoComplete="address-level2" /></div>
      <div><label htmlFor="b-pin" className="label">{t("b2b.register.pincode")}</label><input id="b-pin" name="pincode" className="input" inputMode="numeric" maxLength={6} required autoComplete="postal-code" /></div>
      <p className="text-xs text-ink-faint sm:col-span-2">{t("b2b.register.stateNote")}</p>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 sm:col-span-2" role="alert">{error}</p>}
      <button className="btn-primary justify-self-start sm:col-span-2" disabled={busy}>{busy ? t("b2b.register.submitting") : t("b2b.register.submit")}</button>
    </form>
  );
}
