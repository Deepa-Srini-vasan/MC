"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/i18n/client";
import { apiText } from "../../../account/rich";

export function QuoteActions({ number, creditDays }: { number: string; creditDays: number }) {
  const router = useRouter();
  const t = useT();
  const [method, setMethod] = useState(creditDays > 0 ? "CREDIT" : "BANK_TRANSFER");
  const [po, setPo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function respond(action: "accept" | "decline") {
    setBusy(true); setError(null);
    const res = await fetch("/api/b2b/quotes/respond", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ number, action, paymentMethod: method, poNumber: po || undefined }) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : null;
    setBusy(false);
    if (!res) return setError(t("common.networkError"));
    if (!res.ok) return setError(apiText(t, j));
    if (j.next) router.push(j.next); else router.refresh();
  }

  return (
    <section className="card grid gap-3 p-5">
      <h3 className="font-bold">{t("b2b.quotes.accept")}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="qpm" className="label">{t("b2b.quotes.payment")}</label>
          <select id="qpm" className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
            {creditDays > 0 && <option value="CREDIT">{t("b2b.payment.creditDays", { count: creditDays })}</option>}
            <option value="BANK_TRANSFER">{t("b2b.payment.BANK_TRANSFER")}</option>
            <option value="ONLINE">{t("b2b.payment.ONLINE")}</option>
          </select></div>
        <div><label htmlFor="qpo" className="label">{t("b2b.quotes.po")}</label><input id="qpo" className="input" value={po} onChange={(e) => setPo(e.target.value)} maxLength={40} /></div>
      </div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button className="btn-primary" disabled={busy} onClick={() => respond("accept")}>{busy ? t("b2b.quotes.working") : t("b2b.quotes.acceptPlace")}</button>
        <button className="btn-ghost" disabled={busy} onClick={() => respond("decline")}>{t("b2b.quotes.decline")}</button>
      </div>
    </section>
  );
}
