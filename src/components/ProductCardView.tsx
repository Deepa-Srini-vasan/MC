"use client";

import Link from "next/link";
import { useState } from "react";
import { ProductImage } from "./ProductImage";
import { AddToCartButton } from "./AddToCartButton";
import { WishlistHeart } from "./wishlist/WishlistHeart";
import { rupees, pricePerKg, discountPct } from "@/lib/core/money";
import type { PublicCard } from "@/lib/content/cards";
import { Countdown } from "./promo/Countdown";
import { QuickViewButton } from "./quickview/QuickView";
import { CompareToggle } from "./compare/CompareToggle";
import { useT } from "@/i18n/client";
import { UI_ICONS } from "@/lib/catalog/categoryIcons";
import type { TFn } from "@/i18n/core";

/** Offer badge text comes from src/lib/marketing/offers.ts badgeText() in English; shown in the visitor's language here. */
function offerText(t: Pick<TFn, "dyn">, text: string) {
  let m: RegExpMatchArray | null;
  if ((m = text.match(/^Buy (\d+) Get (\d+)$/))) return t.dyn("card.offer.buyGet", { buy: m[1], get: m[2] }, text);
  if ((m = text.match(/^Extra ([\d.]+)% off$/))) return t.dyn("card.offer.extraOff", { pct: m[1] }, text);
  if ((m = text.match(/^([\d.]+)% off in cart$/))) return t.dyn("card.offer.cartPct", { pct: m[1] }, text);
  if ((m = text.match(/^(₹[\d,]+) off in cart$/))) return t.dyn("card.offer.cartFlat", { amount: m[1] }, text);
  if (text === "Free gift offer") return t.dyn("card.offer.freeGift", undefined, text);
  return text;
}

/** Short chip text for a pack size: "Pack of 1 – 200 g" → "200 g", "Pack of 3 – 600 g" → "3 × 200 g". */
function sizeChip(label: string, netGrams: number) {
  const m = label.match(/^Pack of (\d+)\s*[–-]\s*(.+)$/i);
  if (!m) return label;
  const n = Number(m[1]);
  if (n <= 1) return m[2];
  const each = netGrams / n;
  return Number.isInteger(each) ? `${n} × ${each >= 1000 ? `${each / 1000} kg` : `${each} g`}` : `${n} × ${m[2]}`;
}

/** Product card from browser-safe card data; used by server lists and client strips alike (hence a client component). */
export function ProductCardView({ c, showStock = false, children }: { c: PublicCard; showStock?: boolean; children?: React.ReactNode }) {
  const t = useT();
  const sizes = c.sizes?.length ? c.sizes : [{ ...c.variant, inStock: c.inStock }];
  const [picked, setPicked] = useState(c.variant.id);
  const v = sizes.find((s) => s.id === picked) ?? sizes[0];
  const inStock = v.inStock;
  const off = discountPct(v.mrpPaise, v.pricePaise);
  const badge = "pointer-events-none absolute rounded-full px-2.5 py-1 text-[11px] font-bold uppercase leading-tight tracking-[.04em] text-white";
  return (
    <article className="group flex flex-col rounded-[22px] bg-white p-2.5 shadow-[0_10px_22px_-10px_rgba(40,32,20,.35),0_2px_0_rgba(40,32,20,.06)] transition duration-200 ease-out hover:shadow-[0_16px_30px_-12px_rgba(40,32,20,.42),0_2px_0_rgba(40,32,20,.06)] sm:rounded-[28px] sm:p-[18px]">
      <div className="relative overflow-hidden rounded-[16px] sm:rounded-[20px]" style={{ background: `linear-gradient(160deg, color-mix(in srgb, ${c.imageColor} 10%, #f4f1ec), color-mix(in srgb, ${c.imageColor} 22%, #dcd7cf))` }}>
        <Link href={`/p/${c.slug}`} className="block" tabIndex={-1} aria-hidden>
          <ProductImage name={c.name} color={c.imageColor} imageUrl={c.imageUrl} label={c.milletType ?? undefined} bare className="!rounded-none !object-contain transition duration-300 ease-out group-hover:scale-[1.03]" />
        </Link>
        {off > 0 && <span className={`${badge} left-2.5 top-2.5 max-w-[calc(100%-4rem)] bg-[#b3261e] max-sm:px-2 max-sm:text-[10px] max-sm:tracking-normal`}>{t("common.off", { pct: off })}</span>}
        {c.offer && (
          <span className={`${badge} bottom-2.5 left-2.5 max-w-[64%] bg-leaf-700`} title={c.offer.label}>
            {offerText(t, c.offer.text)}<span className="sr-only">: {c.offer.label}</span>
          </span>
        )}
        {c.isCombo && <span className={`${badge} bottom-2.5 right-2.5 bg-grain-700`}>{t("common.combo")}</span>}
        <WishlistHeart productId={c.id} name={c.name} className="absolute right-2.5 top-2.5 !h-9 !w-9 !ring-0" />
        {/* Quick view stays available, but only shows on hover / keyboard focus so the picture stays clean. */}
        <QuickViewButton slug={c.slug} name={c.name} className="absolute right-2.5 top-[3.25rem] opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100" />
      </div>

      <div className="flex flex-1 flex-col px-1 pt-3 sm:px-0.5 sm:pt-4">
        <Link href={`/p/${c.slug}`} className="font-sans text-[15px] font-extrabold leading-snug text-ink hover:text-leaf-700 sm:text-[19px]">{c.name}</Link>

        {sizes.length > 1 ? (
          <div role="radiogroup" aria-label={t("card.sizes")} className="mt-2 flex flex-wrap gap-1.5 sm:gap-2">
            {/* The chips stay small; an invisible strip above and below makes each one an easy tap target. */}
            {sizes.map((s) => {
              const on = s.id === v.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  title={s.label}
                  onClick={() => setPicked(s.id)}
                  className={`tnum relative rounded-full px-2.5 py-[3px] text-[11.5px] leading-tight transition before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] sm:text-[12.5px] ${
                    on ? "bg-grain-100 font-bold text-ink ring-1 ring-grain-100" : "font-medium text-ink-soft ring-1 ring-ink/25 hover:ring-ink/50"
                  } ${s.inStock ? "" : "line-through opacity-60"}`}
                >
                  {sizeChip(s.label, s.netGrams)}
                </button>
              );
            })}
          </div>
        ) : (
          <span className="mt-2 self-start rounded-full px-2.5 py-[3px] text-[11.5px] font-medium leading-tight text-ink-soft ring-1 ring-ink/25 sm:text-[12.5px]">{sizeChip(v.label, v.netGrams)}</span>
        )}

        {c.shortDesc && <p className="mt-2 line-clamp-2 text-[13px] leading-snug text-ink-soft sm:line-clamp-3 sm:text-[15px] sm:leading-[1.35]">{c.shortDesc}</p>}

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          {c.rating && (
            <span className="font-medium text-ink-soft"><span className="text-grain-600" aria-hidden>★</span><span className="sr-only">{t("common.rated")}</span> {c.rating.avg.toFixed(1)} ({c.rating.count})</span>
          )}
          {c.proof?.bought30 && <span className="font-medium text-grain-700">{t("card.bought", { count: c.proof.bought30 })}</span>}
          {inStock && v.id === c.variant.id && c.proof?.left && <span className="font-medium text-[#b3261e]">{t("common.onlyLeft", { count: c.proof.left })}</span>}
          {showStock && <span className={`font-bold ${inStock ? "text-leaf-700" : "text-[#c2502b]"}`}>{inStock ? t("common.inStock") : t("common.outOfStock")}</span>}
        </div>
        {c.offer?.endsAt && <Countdown endsAt={c.offer.endsAt} className="mt-1 self-start" />}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5 pt-3 sm:pt-4">
          <div className="grid shrink-0">
            <span className="flex items-baseline gap-1.5">
              <span className="tnum text-[19px] font-extrabold leading-none text-ink sm:text-[22px]">{rupees(v.pricePaise)}</span>
              {off > 0 && <span className="tnum text-xs text-ink-faint line-through"><span className="sr-only">{t("common.mrp")} </span>{rupees(v.mrpPaise)}</span>}
            </span>
            <span className="tnum mt-1 whitespace-nowrap text-[10.5px] text-ink-faint">{[pricePerKg(v.pricePaise, v.netGrams), t("common.inclGst")].filter(Boolean).join(" · ")}</span>
          </div>
          {inStock ? (
            <AddToCartButton
              variantId={v.id}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#22b04b] to-[#137a32] px-4 text-[14px] font-bold text-white shadow-[0_8px_18px_-8px_rgba(19,122,50,.65)] transition hover:from-[#2cc457] hover:to-[#168a39] hover:shadow-[0_10px_22px_-8px_rgba(19,122,50,.8)] active:translate-y-px min-w-[9.5rem] flex-1 sm:h-[50px] sm:px-5 sm:text-[15px]"
              info={{ name: c.name, variantLabel: v.label, pricePaise: v.pricePaise }}
              label={t("card.addLabel", { name: c.name, size: v.label })}
            >
              <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/90 shadow-[0_2px_6px_-2px_rgba(80,50,10,.35)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={UI_ICONS.cart} alt="" className="h-[18px] w-[18px]" />
              </span>
              {t("common.addToCart")}
            </AddToCartButton>
          ) : (
            <Link href={`/p/${c.slug}#notify`} className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-[14px] font-semibold text-ink ring-1 ring-ink/25 hover:ring-ink/50 min-w-[9.5rem] flex-1 sm:h-[50px] sm:text-[15px]" aria-label={t("card.notifyLabel", { name: c.name })}>
              <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg> {t("common.notifyMe")}
            </Link>
          )}
        </div>
        <CompareToggle slug={c.slug} name={c.name} className="-mb-1 -ml-2.5 mt-2 self-start" />
        {children}
      </div>
    </article>
  );
}
