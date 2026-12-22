"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useServerForm } from "@/components/useServerForm";
import { useT } from "@/i18n/client";
import { readConsent, writeConsent, CONSENT_EVENT, type Consent } from "@/lib/marketing/analytics";
import type { DeletionBlock } from "@/lib/core/privacyRules";
import { requestCorrection, requestDeletion, sendPrivacyCode, verifyPrivacyCode } from "./actions";

const rupees = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const err = "rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-800";
const okCls = "rounded-2xl bg-leaf-50 px-4 py-3 text-sm font-semibold text-leaf-800";

/** Sends a fresh code to the account's own number, then checks it (restarting the session). */
export function ReauthBox({ phone }: { phone: string }) {
  const t = useT();
  const router = useRouter();
  const [sent, onSend, sending] = useServerForm(sendPrivacyCode);
  const [checked, onVerify, verifying] = useServerForm(verifyPrivacyCode);
  useEffect(() => {
    if (checked?.ok) router.refresh();
  }, [checked?.ok, router]);
  return (
    <div className="grid gap-3">
      <p className="text-sm text-ink-soft">{t("privacy.reauth.text", { phone })}</p>
      <form onSubmit={onSend} method="post">
        <button className="btn-ghost" disabled={sending}>{sending ? t("privacy.reauth.sending") : t("privacy.reauth.send")}</button>
      </form>
      {sent?.error && <p className={err} role="alert">{sent.error}</p>}
      {sent?.ok && (
        <>
          <p className="text-sm text-ink-soft" role="status">{sent.ok}</p>
          {sent.devCode && <p className="text-xs font-semibold text-grain-700">{t("privacy.reauth.devCode", { code: sent.devCode })}</p>}
          <form onSubmit={onVerify} method="post" className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="pr-code" className="label">{t("privacy.reauth.codeLabel")}</label>
              <input id="pr-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required className="input tnum w-36" />
            </div>
            <button className="btn-primary" disabled={verifying}>{verifying ? t("privacy.reauth.verifying") : t("privacy.reauth.verify")}</button>
          </form>
        </>
      )}
      {checked?.error && <p className={err} role="alert">{checked.error}</p>}
      {checked?.ok && <p className={okCls} role="status">{checked.ok}</p>}
    </div>
  );
}

export function CorrectionForm() {
  const t = useT();
  const [state, onSubmit, pending] = useServerForm(requestCorrection);
  return (
    <form onSubmit={onSubmit} method="post" className="grid gap-2" key={state?.ok}>
      <label htmlFor="pr-correct" className="label">{t("privacy.correct.label")}</label>
      <textarea id="pr-correct" name="message" rows={3} minLength={10} maxLength={2000} required className="input" />
      {state?.error && <p className={err} role="alert">{state.error}</p>}
      {state?.ok && <p className={okCls} role="status">{state.ok}</p>}
      <button className="btn-ghost justify-self-start" disabled={pending}>{pending ? t("privacy.correct.sending") : t("privacy.correct.send")}</button>
    </form>
  );
}

/** Reasons the account can't be deleted yet, in the visitor's language. */
export function BlockList({ blocks }: { blocks: DeletionBlock[] }) {
  const t = useT();
  return (
    <ul className="grid gap-2 text-sm">
      {blocks.map((b) => (
        <li key={b.code} className="rounded-2xl bg-grain-50 px-4 py-3 ring-1 ring-grain-300">
          {t.dyn(`privacy.block.${b.code}`, { numbers: (b.numbers ?? []).join(", "), amount: rupees(b.amountPaise ?? 0), count: b.count ?? 0 }, b.code)}
          {b.code === "ACTIVE_SUBSCRIPTION" && <> <Link href="/account/subscriptions" className="font-semibold text-leaf-700 underline">{t("privacy.block.manageSubs")}</Link></>}
        </li>
      ))}
    </ul>
  );
}

export function DeleteForm({ walletPaise, days }: { walletPaise: number; days: number }) {
  const t = useT();
  const router = useRouter();
  const [state, onSubmit, pending] = useServerForm(requestDeletion);
  useEffect(() => {
    if (state?.ok) router.refresh();
  }, [state?.ok, router]);
  return (
    <form onSubmit={onSubmit} method="post" className="grid gap-3">
      {walletPaise > 0 && (
        <div className="grid gap-1">
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="waive" required className="mt-0.5 h-4 w-4 accent-red-700" />
            <span>{t("privacy.delete.walletLabel", { amount: rupees(walletPaise) })}</span>
          </label>
          <input type="hidden" name="waivePaise" value={walletPaise} />
          <p className="pl-7 text-xs text-ink-soft">{t("privacy.delete.walletHelp")}</p>
        </div>
      )}
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="confirm" required className="mt-0.5 h-4 w-4 accent-red-700" />
        <span>{t("privacy.delete.confirmLabel", { days })}</span>
      </label>
      {state?.error && <p className={err} role="alert">{state.error}</p>}
      {state?.blocks && state.blocks.length > 0 && <BlockList blocks={state.blocks} />}
      {state?.ok && <p className={okCls} role="status">{state.ok}</p>}
      <button className="btn-primary justify-self-start bg-red-700 hover:bg-red-800" disabled={pending}>{pending ? t("privacy.delete.deleting") : t("privacy.delete.button")}</button>
    </form>
  );
}

/** The analytics cookie choice lives in this browser only (mc_consent); shown and changed here too. */
export function AnalyticsChoice() {
  const t = useT();
  const [c, setC] = useState<Consent | null | undefined>(undefined);
  useEffect(() => {
    setC(readConsent());
    const on = (e: Event) => setC((e as CustomEvent<Consent>).detail);
    window.addEventListener(CONSENT_EVENT, on);
    return () => window.removeEventListener(CONSENT_EVENT, on);
  }, []);
  const choose = (next: Consent) => {
    const wasOn = readConsent() === "analytics";
    writeConsent(next);
    setC(next);
    // Scripts already running can't be unloaded: reload so they're gone.
    if (wasOn && next === "essential") window.location.reload();
  };
  if (c === undefined) return null;
  return (
    <div className="grid gap-2">
      <p className="text-sm">{c === "analytics" ? t("privacy.consent.analyticsOn") : c === "essential" ? t("privacy.consent.analyticsOff") : t("privacy.consent.analyticsUnset")}</p>
      <div className="flex flex-wrap gap-2">
        {c !== "analytics" && <button type="button" className="btn-ghost px-4 py-1.5 text-sm" onClick={() => choose("analytics")}>{t("privacy.consent.analyticsAccept")}</button>}
        {c !== "essential" && <button type="button" className="btn-ghost px-4 py-1.5 text-sm" onClick={() => choose("essential")}>{t("privacy.consent.analyticsDecline")}</button>}
      </div>
      <p className="text-xs text-ink-soft">{t("privacy.consent.analyticsNote")}</p>
    </div>
  );
}
