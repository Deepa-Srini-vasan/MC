"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/components/cart";
import { QtyStepper } from "@/components/QtyStepper";
import { rupees, discountPct } from "@/lib/core/money";
import { useT } from "@/i18n/client";
import { EmiNote } from "@/components/product/EmiNote";
import type { EmiConfig } from "@/lib/payments/emi";
import { formatDate } from "@/i18n/format";
import { rich } from "@/components/product/rich";
import { NotifyMe, type NotifyInfo } from "./NotifyMe";
import { OneTapBuy } from "@/components/OneTapBuy";

type V = { id: string; label: string; mrpPaise: number; pricePaise: number; netGrams: number; stock: number };

const FREQ = [
  { days: 15, key: "product.buyBox.freq15" },
  { days: 30, key: "product.buyBox.freq30" },
  { days: 45, key: "product.buyBox.freq45" },
  { days: 60, key: "product.buyBox.freq60" },
] as const;

export function BuyBox({ variants, subscribePct, earnPct, notify, productName, emi, initialVariantId }: { variants: V[]; subscribePct: number; earnPct: number; notify?: NotifyInfo; productName?: string; emi?: EmiConfig; initialVariantId?: string }) {
  const { add } = useCart();
  const t = useT();
  const router = useRouter();
  const [mode, setMode] = useState<"once" | "subscribe">("once");
  const [freq, setFreq] = useState(30);
  const [vid, setVid] = useState((variants.find((v) => v.id === initialVariantId) ?? variants.find((v) => v.stock > 0) ?? variants[0])?.id);
  const [qty, setQty] = useState(1);
  const [pin, setPin] = useState("");
  const [pinResult, setPinResult] = useState<string | null>(null);
  const v = variants.find((x) => x.id === vid);
  if (!v) return null;
  const off = discountPct(v.mrpPaise, v.pricePaise);

  async function checkPin(e: React.FormEvent) {
    e.preventDefault();
    setPinResult(t("product.buyBox.checking"));
    const r = await fetch(`/api/pincode?pin=${encodeURIComponent(pin)}`).then((r) => r.json()).catch(() => null);
    if (!r) return setPinResult(t("common.networkError"));
    if (!r.serviceable) return setPinResult(t("product.buyBox.pinInvalid"));
    // The date in the visitor's language (the API sends English text plus the number of days).
    const date = typeof r.etaDays === "number" ? formatDate(Date.now() + r.etaDays * 86_400_000, t.locale, { weekday: "short", day: "numeric", month: "short" }) : r.eta;
    setPinResult(`${t("product.buyBox.deliveryBy", { date })} · ${t(r.codAllowed ? "product.buyBox.codAvailable" : "product.buyBox.prepaidOnly")}`);
  }

  return (
    <div className="grid gap-5 rounded-xl border border-line bg-white p-5">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="tnum text-3xl font-bold">{rupees(v.pricePaise)}</span>
          {off > 0 && (
            <>
              <span className="tnum text-ink-faint">{t("common.mrp")} <s>{rupees(v.mrpPaise)}</s></span>
              <span className="pill bg-grain-500 text-ink">{t("common.off", { pct: off })}</span>
            </>
          )}
        </div>
        <span className="tnum text-xs text-ink-soft">
          {t("product.buyBox.inclTaxes")}
          {v.netGrams > 0 && <> · {t("common.perKg", { price: rupees(Math.round((v.pricePaise * 1000) / v.netGrams), { decimals: true }) })}</>}
        </span>
        {/* Subscriptions renew by mandate or pay link, so EMI is shown for one-time buys only. */}
        {emi && mode === "once" && v.stock > 0 && <EmiNote amountPaise={v.pricePaise * qty} cfg={emi} />}
      </div>

      {variants.length > 1 && (
        <fieldset className="grid gap-2">
          <legend className="label">{t("product.buyBox.packSize")}</legend>
          <div className="flex flex-wrap gap-2">
            {variants.map((x) => (
              <button
                key={x.id}
                type="button"
                onClick={() => { setVid(x.id); setQty(1); }}
                aria-pressed={x.id === vid}
                disabled={x.stock <= 0 && !notify}
                className={`rounded-lg border px-3 py-2 text-left text-sm disabled:opacity-40 ${x.stock <= 0 && x.id !== vid ? "opacity-60" : ""} ${x.id === vid ? "border-leaf-700 bg-leaf-50 ring-1 ring-leaf-700" : "border-line hover:border-leaf-500"}`}
              >
                <span className="block font-semibold">{x.label}</span>
                <span className="tnum text-xs text-ink-soft">{rupees(x.pricePaise)}{x.stock <= 0 ? ` · ${t("common.outOfStock")}` : ""}</span>
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {v.stock > 0 && v.stock <= 10 && <p className="text-sm font-semibold text-grain-700">{t("product.buyBox.onlyLeft", { count: v.stock })}</p>}

      {subscribePct > 0 && v.stock > 0 && (
        <fieldset className="grid gap-2">
          <legend className="label">{t("product.buyBox.howLike")}</legend>
          <label className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-3 text-sm ${mode === "once" ? "border-leaf-700 bg-leaf-50" : "border-line"}`}>
            <span className="flex items-center gap-2"><input type="radio" name="mode" checked={mode === "once"} onChange={() => setMode("once")} className="accent-leaf-700" />{t("product.buyBox.oneTime")}</span>
            <span className="tnum font-semibold">{rupees(v.pricePaise * qty)}</span>
          </label>
          <div className={`grid gap-2 rounded-lg border p-3 text-sm ${mode === "subscribe" ? "border-leaf-700 bg-leaf-50" : "border-line"}`}>
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <span className="flex items-center gap-2"><input type="radio" name="mode" checked={mode === "subscribe"} onChange={() => setMode("subscribe")} className="accent-leaf-700" />
                <span>{rich(t("product.buyBox.subscribeSave"), "pct", <b className="text-leaf-700">{subscribePct}%</b>)}</span></span>
              <span className="tnum font-semibold">{rupees(Math.round((v.pricePaise * qty * (100 - subscribePct)) / 100))}</span>
            </label>
            {mode === "subscribe" && (
              <div className="grid gap-2 pl-6">
                <label htmlFor="freq" className="sr-only">{t("product.buyBox.freqLabel")}</label>
                <select id="freq" className="input py-2" value={freq} onChange={(e) => setFreq(Number(e.target.value))}>
                  {FREQ.map((f) => <option key={f.days} value={f.days}>{t(f.key)}</option>)}
                </select>
                <span className="text-xs text-ink-soft">{t("product.buyBox.autoNote")}</span>
              </div>
            )}
          </div>
        </fieldset>
      )}

      {v.stock <= 0 && notify ? <NotifyMe variantId={v.id} label={v.label} info={notify} /> : (
      <div className="flex flex-wrap items-center gap-3">
        <QtyStepper value={qty} max={Math.min(v.stock, mode === "subscribe" ? 20 : 50)} onChange={(q) => setQty(Math.max(1, q))} />
        {mode === "subscribe" ? (
          <button className="btn-primary flex-1 py-3 text-base" onClick={() => router.push(`/subscribe?v=${v.id}&q=${qty}&f=${freq}`)}>{t("product.buyBox.subscribe")}</button>
        ) : (
          <button className="btn-primary flex-1 py-3 text-base" disabled={v.stock <= 0} onClick={() => add(v.id, qty, { name: productName, variantLabel: v.label, pricePaise: v.pricePaise })}>
            {v.stock <= 0 ? t("common.outOfStock") : t("common.addToCart")}
          </button>
        )}
      </div>
      )}
      {mode === "once" && v.stock > 0 && <OneTapBuy lines={[{ variantId: v.id, qty: Math.min(qty, v.stock) }]} />}
      {earnPct > 0 && v.stock > 0 && (
        <p className="text-xs text-ink-soft">
          {rich(t("product.buyBox.earn"), "points", (
            <b className="text-leaf-700">{t("product.buyBox.points", { count: Math.floor(((mode === "subscribe" ? v.pricePaise * (100 - subscribePct) / 100 : v.pricePaise) * qty / 100) * earnPct / 100) })}</b>
          ))}
        </p>
      )}

      <form onSubmit={checkPin} className="grid gap-2 border-t border-line pt-4">
        <label htmlFor="pin" className="label">{t("product.buyBox.checkDelivery")}</label>
        <div className="flex gap-2">
          <input id="pin" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} className="input min-w-0 flex-1" placeholder={t("product.buyBox.pincodePh")} />
          <button className="btn-ghost shrink-0" disabled={pin.length !== 6}>{t("product.buyBox.check")}</button>
        </div>
        {pinResult && <p className="text-sm text-ink-soft" aria-live="polite">{pinResult}</p>}
      </form>
    </div>
  );
}
