"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { OtpLogin } from "@/components/OtpLogin";
import { QtyStepper } from "@/components/QtyStepper";
import { rupees } from "@/lib/core/money";
import type { Quote } from "@/lib/catalog/pricing";
import { useT } from "@/i18n/client";
import { apiText, msgText } from "../account/rich";
import type { TFn } from "@/i18n/core";
import type { TKey } from "@/i18n/types";

/** Stock problems from /api/cart/quote, in the visitor's language. */
function problemText(t: TFn<TKey>, p: string) {
  let m = /^(.+) \((.+)\) is out of stock$/.exec(p);
  if (m) return t("account.subscribe.outOfStock", { name: m[1], label: m[2] });
  m = /^Only (\d+) left of (.+) \((.+)\)$/.exec(p);
  if (m) return t("account.subscribe.onlyLeft", { count: m[1], name: m[2], label: m[3] });
  return msgText(t, p);
}

type Props = {
  variant: { id: string; name: string; label: string };
  initialQty: number;
  initialFreq: number;
  frequencies: { days: number; label: string }[];
  user: { phone: string; name: string | null } | null;
  addresses: { id: string; text: string }[];
  states: string[];
};

export function SubscribeClient({ variant, initialQty, initialFreq, frequencies, user, addresses, states }: Props) {
  const router = useRouter();
  const t = useT();
  const [qty, setQty] = useState(initialQty);
  const [freq, setFreq] = useState(initialFreq);
  const [addressId, setAddressId] = useState(addresses[0]?.id ?? "new");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/cart/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines: [{ variantId: variant.id, qty }], subscribe: true }) })
      .then((r) => r.json()).then(setQuote).catch(() => {});
  }, [qty, variant.id]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError(null);
    const fd = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
    const body = {
      items: [{ variantId: variant.id, qty }],
      frequencyDays: freq,
      ...(addressId !== "new"
        ? { addressId }
        : { address: { name: fd.name, phone: fd.phone, line1: fd.line1, line2: fd.line2 || null, city: fd.city, state: fd.state, pincode: fd.pincode } }),
    };
    const res = await fetch("/api/subscriptions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await res.json();
    if (!res.ok) { setBusy(false); return setError(apiText(t, j)); }
    router.push(j.next);
  }

  const freqLabel = frequencies.find((f) => f.days === freq)?.label.toLowerCase();

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_340px]">
      <div className="grid content-start gap-5">
        <section className="card grid gap-4 p-5">
          <h2 className="font-bold">{t("account.subscribe.yourBox")}</h2>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0"><b>{variant.name}</b><span className="block text-sm text-ink-soft">{variant.label}</span></span>
            <QtyStepper value={qty} max={20} onChange={(q) => setQty(Math.max(1, q))} />
          </div>
          <div><label htmlFor="sf" className="label">{t("account.subscribe.deliver")}</label>
            <select id="sf" className="input" value={freq} onChange={(e) => setFreq(Number(e.target.value))}>
              {frequencies.map((f) => <option key={f.days} value={f.days}>{f.label}</option>)}
            </select></div>
        </section>

        {!user ? (
          <section className="card grid max-w-sm gap-4 p-5">
            <h2 className="font-bold">{t("account.subscribe.loginToContinue")}</h2>
            <OtpLogin onDone={() => router.refresh()} />
          </section>
        ) : (
          <form id="subform" onSubmit={submit} className="card grid gap-4 p-5">
            <h2 className="font-bold">{t("account.subscribe.deliverTo")}</h2>
            {addresses.map((a) => (
              <label key={a.id} className={`flex gap-3 rounded-lg border p-3 text-sm ${addressId === a.id ? "border-leaf-700 bg-leaf-50" : "border-line"}`}>
                <input type="radio" name="addr" checked={addressId === a.id} onChange={() => setAddressId(a.id)} className="accent-leaf-700" />{a.text}
              </label>
            ))}
            {addresses.length > 0 && (
              <label className={`flex gap-3 rounded-lg border p-3 text-sm ${addressId === "new" ? "border-leaf-700 bg-leaf-50" : "border-line"}`}>
                <input type="radio" name="addr" checked={addressId === "new"} onChange={() => setAddressId("new")} className="accent-leaf-700" />{t("account.subscribe.newAddress")}
              </label>
            )}
            {addressId === "new" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label htmlFor="s-name" className="label">{t("account.subscribe.fullName")}</label><input id="s-name" name="name" defaultValue={user.name ?? ""} className="input" required /></div>
                <div><label htmlFor="s-phone" className="label">{t("account.addresses.mobile")}</label><input id="s-phone" name="phone" defaultValue={user.phone} className="input" inputMode="numeric" required /></div>
                <div className="sm:col-span-2"><label htmlFor="s-l1" className="label">{t("account.addresses.line1")}</label><input id="s-l1" name="line1" className="input" required /></div>
                <div className="sm:col-span-2"><label htmlFor="s-l2" className="label">{t("account.addresses.line2")}</label><input id="s-l2" name="line2" className="input" /></div>
                <div><label htmlFor="s-pin" className="label">{t("account.addresses.pincode")}</label><input id="s-pin" name="pincode" className="input" inputMode="numeric" maxLength={6} required /></div>
                <div><label htmlFor="s-city" className="label">{t("account.subscribe.city")}</label><input id="s-city" name="city" className="input" required /></div>
                <div className="sm:col-span-2"><label htmlFor="s-state" className="label">{t("account.addresses.state")}</label>
                  <select id="s-state" name="state" defaultValue="Tamil Nadu" className="input">{states.map((s) => <option key={s}>{s}</option>)}</select></div>
              </div>
            )}
          </form>
        )}
      </div>

      <aside className="card grid h-max gap-3 p-5">
        <h2 className="font-bold">{t("account.subscribe.eachDelivery")}</h2>
        {!quote ? <p className="text-sm text-ink-soft">{t("account.subscribe.calculating")}</p> : (
          <dl className="tnum grid gap-1.5 text-sm">
            <div className="flex justify-between"><dt>{qty} × {variant.label}</dt><dd>{rupees(quote.subtotalPaise)}</dd></div>
            <div className="flex justify-between text-leaf-700"><dt>{t("account.subscribe.subDiscount")}</dt><dd>−{rupees(quote.subscriptionDiscountPaise)}</dd></div>
            <div className="flex justify-between"><dt>{t("account.subscribe.shipping")}</dt><dd>{quote.shippingPaise ? rupees(quote.shippingPaise) : t("common.free")}</dd></div>
            <div className="flex justify-between border-t border-line pt-2 text-base font-bold"><dt>{t("common.total")}</dt><dd>{rupees(quote.totalPaise)}</dd></div>
            <p className="text-xs text-ink-faint">{t("account.subscribe.priceNote")}</p>
          </dl>
        )}
        {quote?.problems.map((p) => <p key={p} className="rounded-lg bg-grain-50 px-3 py-2 text-xs text-grain-700">{problemText(t, p)}</p>)}
        <ul className="grid gap-1 border-t border-line pt-3 text-xs text-ink-soft">
          <li>✓ {t("account.subscribe.firstBox", { freq: freqLabel ?? "" })}</li>
          <li>✓ {t("account.subscribe.payNote")}</li>
          <li>✓ {t("account.subscribe.reminder")}</li>
          <li>✓ {t("account.subscribe.earn")}</li>
        </ul>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
        <button form="subform" className="btn-primary w-full py-3" disabled={!user || busy || !quote || quote.problems.length > 0}>
          {busy ? t("account.subscribe.starting") : quote ? t("account.subscribe.startPay", { amount: rupees(quote.totalPaise) }) : t("account.subscribe.start")}
        </button>
      </aside>
    </div>
  );
}
