"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";
import { apiErrorText } from "@/i18n/apiError";

export type NotifyInfo = { loggedIn: boolean; phoneHint: string | null; waiting: string[] };

/** "Notify me when back" for one out-of-stock pack. Logged-in shoppers tap once; others enter a mobile number. */
export function NotifyMe({ variantId, label, info }: { variantId: string; label: string; info: NotifyInfo }) {
  const t = useT();
  const [waiting, setWaiting] = useState<Set<string>>(() => new Set(info.waiting));
  const [hint, setHint] = useState<string | null>(info.phoneHint);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; v: string } | null>(null);
  const isWaiting = waiting.has(variantId);

  async function call(method: "POST" | "DELETE") {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/stock-alerts", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variantId, ...(info.loggedIn ? {} : { phone }) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setMsg({ ok: false, text: apiErrorText(t, d), v: variantId });
        if (d.status === "in_stock") setTimeout(() => location.reload(), 1200);
        return;
      }
      const next = new Set(waiting);
      if (method === "POST") {
        next.add(variantId);
        if (d.phoneHint) setHint(d.phoneHint);
        setMsg({ ok: true, text: d.phoneHint ? t("product.notify.doneTo", { phone: d.phoneHint, label }) : t("product.notify.done", { label }), v: variantId });
      } else {
        next.delete(variantId);
        setMsg({ ok: true, text: t("product.notify.cancelled"), v: variantId });
      }
      setWaiting(next);
    } catch {
      setMsg({ ok: false, text: t("common.networkError"), v: variantId });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div id="notify" className="grid scroll-mt-24 gap-3 rounded-lg border border-dashed border-grain-500 bg-grain-50 p-4">
      <div className="grid gap-0.5">
        <span className="font-semibold">{t("product.notify.outOfStock", { label })}</span>
        <span className="text-sm text-ink-soft">
          {isWaiting
            ? hint ? t("product.notify.waitingTo", { phone: hint }) : t("product.notify.waiting")
            : info.loggedIn
              ? hint ? t("product.notify.loggedInOn", { phone: hint }) : t("product.notify.loggedIn")
              : t("product.notify.guest")}
        </span>
      </div>
      {isWaiting ? (
        <button type="button" className="btn-ghost justify-self-start py-2" disabled={busy} onClick={() => call("DELETE")}>
          {busy ? t("product.notify.cancelling") : t("product.notify.cancel")}
        </button>
      ) : info.loggedIn ? (
        <button type="button" className="btn-primary py-3 text-base" disabled={busy} onClick={() => call("POST")}>
          {busy ? t("common.saving") : t("product.notify.notifyBack")}
        </button>
      ) : (
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); call("POST"); }}>
          <label htmlFor={`notify-${variantId}`} className="label">{t("product.notify.numberLabel")}</label>
          <div className="flex flex-wrap gap-2">
            <span className="flex items-center rounded-lg border border-line bg-white px-3 text-sm text-ink-soft" aria-hidden>+91</span>
            <input
              id={`notify-${variantId}`}
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={10}
              required
              pattern="[6-9][0-9]{9}"
              title={t("product.notify.phoneTitle")}
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
              className="input min-w-0 flex-1"
              placeholder={t("product.notify.phonePh")}
            />
            <button className="btn-primary" disabled={busy || phone.length !== 10}>{busy ? t("common.saving") : t("common.notifyMe")}</button>
          </div>
          <span className="text-xs text-ink-faint">{t("product.notify.privacy")}</span>
        </form>
      )}
      {msg && msg.v === variantId && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-leaf-800" : "text-red-800"}`}>{msg.text}</p>}
    </div>
  );
}
