"use client";

import Link from "next/link";
import Script from "next/script";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { OtpLogin } from "@/components/OtpLogin";
import { rupees } from "@/lib/core/money";
import { useT } from "@/i18n/client";
import { apiErrorText } from "@/i18n/apiError";
import { formatDate } from "@/i18n/format";
import { rich } from "@/components/product/rich";

type Props = {
  user: { name: string | null } | null;
  amounts: number[];
  min: number;
  max: number;
  mode: "razorpay" | "test" | "none";
};
type Done = { code: string | null; last4: string | null; scheduledFor: string | null };
declare global {
  interface Window { Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: () => void) => void } }
}

const MESSAGE_MAX = 200;
const todayIst = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

export function GiftCardBuyClient({ user, amounts, min, max, mode }: Props) {
  const router = useRouter();
  const t = useT();
  const [preset, setPreset] = useState<number | "custom">(amounts[1] ?? amounts[0]);
  const [custom, setCustom] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [fromName, setFromName] = useState(user?.name ?? "");
  const [message, setMessage] = useState("");
  const [later, setLater] = useState(false);
  const [sendDate, setSendDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ id: string; amountPaise: number } | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [copied, setCopied] = useState(false);

  const amountPaise = preset === "custom" ? Math.round(Number(custom || 0)) * 100 : preset;
  const amountOk = Number.isFinite(amountPaise) && amountPaise >= min && amountPaise <= max;

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!amountOk) return setError(t("giftCards.buy.amountRange", { min: rupees(min), max: rupees(max) }));
    setBusy(true);
    const res = await fetch("/api/gift-cards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amountPaise, recipientName, recipientPhone, fromName, message: message.trim() || null, sendDate: later ? sendDate : null }),
    }).catch(() => null);
    setBusy(false);
    if (!res) return setError(t("common.networkError"));
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return setError(apiErrorText(t, j));
    setPending({ id: j.id, amountPaise: j.amountPaise });
    if (mode === "razorpay") void payRazorpay(j.id);
  }

  async function payRazorpay(id: string) {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/gift-cards/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
    const o = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok || !window.Razorpay) {
      setBusy(false);
      return setError(apiErrorText(t, o, t("giftCards.buy.payLoadFailed")));
    }
    const rzp = new window.Razorpay({
      key: o.key, amount: o.amount, currency: "INR", order_id: o.gatewayOrderId,
      name: "Nutri Foodzee", description: t("giftCards.buy.rzpDescription"),
      prefill: { name: o.name, contact: o.contact, email: o.email },
      theme: { color: "#2f5422" },
      handler: async (resp: Record<string, string>) => {
        const v = await fetch("/api/gift-cards/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(resp) });
        const r = await v.json().catch(() => ({}));
        setBusy(false);
        if (v.ok) setDone({ code: r.code ?? null, last4: r.last4 ?? null, scheduledFor: r.scheduledFor ?? null });
        else setError(t("giftCards.buy.notConfirmed"));
      },
      modal: { ondismiss: () => setBusy(false) },
    });
    rzp.on("payment.failed", () => setError(t("giftCards.buy.payFailed")));
    rzp.open();
  }

  async function payTest(outcome: "success" | "fail") {
    if (!pending) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/gift-cards/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: pending.id, outcome }) }).catch(() => null);
    const r = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (res?.ok && r.ok) setDone({ code: r.code ?? null, last4: r.last4 ?? null, scheduledFor: r.scheduledFor ?? null });
    else setError(res ? apiErrorText(t, r, t("giftCards.buy.payFailed")) : t("common.networkError"));
  }

  if (!user) {
    return (
      <section className="card mx-auto grid w-full max-w-md gap-4 p-6">
        <h2 className="text-lg font-bold">{t("giftCards.buy.loginTitle")}</h2>
        <p className="text-sm text-ink-soft">{t("giftCards.buy.loginIntro")}</p>
        <OtpLogin onDone={() => router.refresh()} />
      </section>
    );
  }

  if (done) {
    const when = done.scheduledFor ? formatDate(done.scheduledFor, t.locale, { day: "numeric", month: "long", year: "numeric" }) : null;
    const name = <b>{recipientName}</b>;
    return (
      <section className="card mx-auto grid w-full max-w-lg gap-4 border-leaf-500 p-6 text-center" aria-live="polite">
        <p className="text-4xl" aria-hidden>🎉</p>
        <h2 className="font-display text-2xl font-bold text-leaf-800">{t("giftCards.buy.paidTitle")}</h2>
        {when ? (
          <p>{rich(t("giftCards.buy.paidScheduled", { date: when }), "name", name)}</p>
        ) : done.last4 ? (
          <p>{rich(t("giftCards.buy.paidSentLast4", { last4: done.last4 }), "name", name)}</p>
        ) : (
          <p>{rich(t("giftCards.buy.paidSent"), "name", name)}</p>
        )}
        {done.code && (
          <div className="grid gap-2 rounded-xl border-2 border-dashed border-leaf-500 bg-leaf-50 p-4">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("giftCards.buy.codeLabel")}</span>
            <span className="select-all break-all font-mono text-xl font-bold tracking-wider sm:text-2xl">{done.code}</span>
            <button type="button" className="btn-ghost justify-self-center py-1.5" onClick={async () => {
              try { await navigator.clipboard.writeText(done.code!); setCopied(true); } catch { /* the code stays selectable */ }
            }}>{copied ? t("giftCards.buy.copied") : t("giftCards.buy.copyCode")}</button>
            <p className="text-xs text-grain-700">{t("giftCards.buy.codeOnce")}</p>
          </div>
        )}
        <div className="flex flex-wrap justify-center gap-2">
          <Link href="/account/rewards#wallet" className="btn-primary">{t("giftCards.buy.myCards")}</Link>
          <button type="button" className="btn-ghost" onClick={() => { setDone(null); setPending(null); setRecipientName(""); setRecipientPhone(""); setMessage(""); setCopied(false); }}>{t("giftCards.buy.sendAnother")}</button>
        </div>
      </section>
    );
  }

  if (pending && mode === "test") {
    return (
      <section className="card mx-auto grid w-full max-w-md gap-4 p-6">
        <h2 className="text-lg font-bold">{t("giftCards.buy.payTitle", { amount: rupees(pending.amountPaise) })}</h2>
        <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm text-grain-700">
          {t("giftCards.buy.testMode")}
        </p>
        <button className="btn-primary py-3" onClick={() => payTest("success")} disabled={busy}>{t("giftCards.buy.simulateOk")}</button>
        <button className="btn-ghost" onClick={() => payTest("fail")} disabled={busy}>{t("giftCards.buy.simulateFail")}</button>
        <button type="button" className="text-sm text-leaf-700 underline" onClick={() => setPending(null)} disabled={busy}>{t("giftCards.buy.changeDetails")}</button>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
      </section>
    );
  }

  return (
    <form onSubmit={start} className="mx-auto grid w-full max-w-3xl gap-6 lg:grid-cols-[1fr_280px]">
      {mode === "razorpay" && <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" />}
      <div className="grid content-start gap-5">
        <fieldset className="card grid gap-3 p-5">
          <legend className="sr-only">{t("giftCards.buy.amount")}</legend>
          <h2 className="text-lg font-bold" aria-hidden>{t("giftCards.buy.amount")}</h2>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("giftCards.buy.amountAria")}>
            {amounts.map((a) => (
              <label key={a} className={`cursor-pointer rounded-full border-2 px-4 py-2 font-bold ${preset === a ? "border-leaf-700 bg-leaf-50 text-leaf-800" : "border-line"}`}>
                <input type="radio" name="amount" className="sr-only" checked={preset === a} onChange={() => setPreset(a)} />
                <span className="tnum">{rupees(a)}</span>
              </label>
            ))}
            <label className={`cursor-pointer rounded-full border-2 px-4 py-2 font-bold ${preset === "custom" ? "border-leaf-700 bg-leaf-50 text-leaf-800" : "border-line"}`}>
              <input type="radio" name="amount" className="sr-only" checked={preset === "custom"} onChange={() => setPreset("custom")} />
              {t("giftCards.buy.otherAmount")}
            </label>
          </div>
          {preset === "custom" && (
            <div className="max-w-xs">
              <label htmlFor="gc-custom" className="label">{t("giftCards.buy.customLabel", { min: min / 100, max: (max / 100).toLocaleString("en-IN") })}</label>
              <input id="gc-custom" className="input tnum" inputMode="numeric" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 5))} required autoFocus />
            </div>
          )}
        </fieldset>

        <fieldset className="card grid gap-3 p-5 sm:grid-cols-2">
          <legend className="sr-only">{t("giftCards.buy.whoFor")}</legend>
          <h2 className="text-lg font-bold sm:col-span-2" aria-hidden>{t("giftCards.buy.whoFor")}</h2>
          <div>
            <label htmlFor="gc-rname" className="label">{t("giftCards.buy.recipientName")}</label>
            <input id="gc-rname" className="input" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} required minLength={2} maxLength={60} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="gc-rphone" className="label">{t("giftCards.buy.recipientPhone")}</label>
            <input id="gc-rphone" className="input tnum" inputMode="numeric" maxLength={10} minLength={10} pattern="[6-9][0-9]{9}" title={t("giftCards.buy.phoneTitle")}
              value={recipientPhone} onChange={(e) => setRecipientPhone(e.target.value.replace(/\D/g, ""))} required autoComplete="off" />
          </div>
          <div>
            <label htmlFor="gc-from" className="label">{t("giftCards.buy.from")}</label>
            <input id="gc-from" className="input" value={fromName} onChange={(e) => setFromName(e.target.value)} required minLength={2} maxLength={60} placeholder={t("giftCards.buy.fromPh")} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="gc-msg" className="label">{t("giftCards.buy.message")}</label>
            <textarea id="gc-msg" className="input min-h-20" rows={3} maxLength={MESSAGE_MAX} value={message} onChange={(e) => setMessage(e.target.value.slice(0, MESSAGE_MAX))}
              aria-describedby="gc-msg-count" placeholder={t("giftCards.buy.messagePh")} />
            <p id="gc-msg-count" className="tnum mt-1 text-right text-xs text-ink-faint">{message.length}/{MESSAGE_MAX}</p>
          </div>
        </fieldset>

        <fieldset className="card grid gap-3 p-5">
          <legend className="sr-only">{t("giftCards.buy.when")}</legend>
          <h2 className="text-lg font-bold" aria-hidden>{t("giftCards.buy.when")}</h2>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="when" checked={!later} onChange={() => setLater(false)} className="accent-leaf-700" /> {t("giftCards.buy.now")}</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="when" checked={later} onChange={() => setLater(true)} className="accent-leaf-700" /> {t("giftCards.buy.later")}</label>
          {later && (
            <div className="max-w-xs">
              <label htmlFor="gc-date" className="label">{t("giftCards.buy.date")}</label>
              <input id="gc-date" type="date" className="input" min={todayIst()} value={sendDate} onChange={(e) => setSendDate(e.target.value)} required />
            </div>
          )}
        </fieldset>
      </div>

      <aside className="card grid h-max gap-4 p-5 lg:sticky lg:top-24">
        <div className="grid gap-1 rounded-xl bg-gradient-to-br from-leaf-700 to-leaf-900 p-4 text-white" aria-hidden>
          <span className="text-xs uppercase tracking-wide opacity-80">{t("giftCards.buy.cardLabel")}</span>
          <span className="tnum text-3xl font-bold">{amountOk ? rupees(amountPaise) : "₹—"}</span>
          <span className="truncate text-sm opacity-90">{t("giftCards.buy.cardFor", { name: recipientName || t("giftCards.buy.someoneSpecial") })}</span>
          <span className="truncate text-xs opacity-80">{t("giftCards.buy.cardFrom", { name: fromName || t("giftCards.buy.you") })}</span>
        </div>
        <dl className="grid gap-1 text-sm">
          <div className="flex justify-between font-bold"><dt>{t("giftCards.buy.toPay")}</dt><dd className="tnum">{amountOk ? rupees(amountPaise) : "—"}</dd></div>
          <p className="text-xs text-ink-faint">{t("giftCards.buy.noGst")}</p>
        </dl>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
        {mode === "none" ? (
          <p className="text-sm text-red-700">{t("giftCards.buy.notSetUp")}</p>
        ) : (
          <button className="btn-primary w-full py-3 text-base" disabled={busy || !amountOk}>
            {busy ? t("giftCards.buy.wait") : amountOk ? t("giftCards.buy.pay", { amount: rupees(amountPaise) }) : t("giftCards.buy.payPlain")}
          </button>
        )}
        <p className="text-center text-xs text-ink-faint">
          {t("giftCards.buy.termsBefore")} <Link href="/policies/terms" className="underline">{t("giftCards.buy.termsLink")}</Link>{t("giftCards.buy.termsAfter")}
        </p>
      </aside>
    </form>
  );
}
