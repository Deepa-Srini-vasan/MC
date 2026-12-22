"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { rupees } from "@/lib/core/money";
import { useT } from "@/i18n/client";
import { apiErrorText } from "@/i18n/apiError";

/** "Add a gift card to your wallet". Used on /gift-cards/redeem and the account page. */
export function RedeemBox({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const t = useT();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Shows the code as XXXX-XXXX-XXXX-XXXX while typing.
  const onChange = (v: string) => {
    const bare = v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
    setCode(bare.match(/.{1,4}/g)?.join("-") ?? "");
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/gift-cards/redeem", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) }).catch(() => null);
    if (!res) {
      setBusy(false);
      return setMsg({ ok: false, text: t("common.networkError") });
    }
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: apiErrorText(t, j) });
    setCode("");
    setMsg({ ok: true, text: t("giftCards.redeem.added", { amount: rupees(j.amountPaise), balance: rupees(j.balancePaise, { decimals: true }) }) });
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid gap-2">
      <label htmlFor={compact ? "gc-code-a" : "gc-code"} className="label">{t("giftCards.redeem.codeLabel")}</label>
      <div className="flex flex-wrap gap-2">
        <input id={compact ? "gc-code-a" : "gc-code"} className="input min-w-0 flex-1 font-mono uppercase tracking-wider" value={code} onChange={(e) => onChange(e.target.value)}
          placeholder="XXXX-XXXX-XXXX-XXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={19} required aria-describedby={msg ? "gc-msg-r" : undefined} />
        <button className="btn-primary" disabled={busy || code.replace(/-/g, "").length !== 16}>{busy ? t("giftCards.redeem.adding") : t("giftCards.redeem.add")}</button>
      </div>
      {msg && (
        <p id="gc-msg-r" className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-leaf-50 text-leaf-800" : "bg-red-50 text-red-800"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p>
      )}
    </form>
  );
}
