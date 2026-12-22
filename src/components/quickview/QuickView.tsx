"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCart } from "@/components/cart";
import { ProductImage } from "@/components/ProductImage";
import { CompareToggle } from "@/components/compare/CompareToggle";
import { rupees, pricePerKg, discountPct } from "@/lib/core/money";
import { useT } from "@/i18n/client";
import { apiErrorText } from "@/i18n/apiError";
import type { TFn } from "@/i18n/core";
import { milletLabel } from "@/components/catalogLabels";

type QV = {
  id: string; slug: string; name: string; shortDesc: string; imageUrl: string | null; imageColor: string; milletType: string | null; isVeg: boolean;
  rating: { avg: number; count: number } | null; bought30: number | null;
  variants: { id: string; label: string; pricePaise: number; mrpPaise: number; netGrams: number; inStock: boolean; left: number | null }[];
};

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** "Quick view" trigger for product cards: a pill on hover (mouse) and an always-visible icon on touch screens. */
export function QuickViewButton({ slug, name, className = "" }: { slug: string; name: string; className?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    btn.current?.focus();
  }, []);
  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={t("card.quick.openFor", { name })}
        className={`grid h-10 min-w-10 place-items-center gap-1.5 rounded-full bg-white/95 px-2 text-xs font-extrabold text-ink shadow ring-1 ring-line transition hover:bg-white hover:text-leaf-700 focus-visible:opacity-100 [@media(hover:hover)]:grid-flow-col [@media(hover:hover)]:px-3 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100 ${className}`}
      >
        <span aria-hidden className="art art-eye h-5 w-5" />
        <svg viewBox="0 0 24 24" className="art-off-eye h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
        </svg>
        <span className="hidden [@media(hover:hover)]:inline">{t("card.quick.open")}</span>
      </button>
      {open && <QuickViewDialog slug={slug} name={name} onClose={close} />}
    </>
  );
}

function QuickViewDialog({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  const [data, setData] = useState<QV | null>(null);
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [vid, setVid] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const { add } = useCart();

  useEffect(() => {
    let off = false;
    fetch(`/api/products/quick/${encodeURIComponent(slug)}`)
      .then(async (r) => {
        if (r.ok) return r.json();
        const body = await r.json().catch(() => null);
        // A missing product reads better as "couldn't load" than the API's bare "Not found".
        return Promise.reject(r.status === 404 ? t("card.quick.failed") : apiErrorText(t as unknown as TFn, body, t("card.quick.failed")));
      })
      .then((d: QV) => {
        if (off) return;
        setData(d);
        setVid((d.variants.find((v) => v.inStock) ?? d.variants[0])?.id ?? null);
      })
      .catch((e: unknown) => !off && setError(typeof e === "string" ? e : e instanceof TypeError ? t("common.networkError") : t("card.quick.failed")));
    return () => { off = true; };
  }, [slug, t]);

  // Focus the dialog, trap Tab inside it, close on Escape, and stop the page scrolling behind it.
  useEffect(() => {
    const el = panel.current;
    el?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
      if (e.key !== "Tab" || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const v = data?.variants.find((x) => x.id === vid) ?? null;
  const off = v ? discountPct(v.mrpPaise, v.pricePaise) : 0;

  return createPortal(
    <div className="theme-organic fixed inset-0 z-[60] flex items-end justify-center !bg-black/45 sm:items-center sm:p-6" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-[28px] border-2 border-line bg-white p-4 shadow-2xl outline-none sm:max-w-3xl sm:rounded-[28px] sm:p-6"
      >
        <button type="button" onClick={onClose} className="absolute right-3 top-3 z-10 grid h-10 w-10 place-items-center rounded-full bg-white text-2xl leading-none shadow ring-1 ring-line hover:text-[#c2502b]" aria-label={t("common.close")}>×</button>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="mx-auto w-full max-w-[260px] sm:max-w-none">
            {data ? (
              <ProductImage name={data.name} color={data.imageColor} imageUrl={data.imageUrl} label={data.milletType ?? undefined} />
            ) : (
              <div className="aspect-square w-full animate-pulse rounded-[24px] bg-grain-50" />
            )}
          </div>
          <div className="grid content-start gap-3">
            <h2 id={titleId} className="pr-10 font-display text-2xl font-bold leading-tight">{data?.name ?? name}</h2>
            {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
            {!data && !error && <p className="text-sm text-ink-soft" role="status">{t("common.loading")}</p>}
            {data && (
              <>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  {data.rating && <span className="font-bold text-ink-soft"><span className="text-grain-600" aria-hidden>★ </span>{t("card.quick.rated", { avg: data.rating.avg.toFixed(1), count: data.rating.count })}</span>}
                  {data.isVeg && <span className="font-semibold text-leaf-700">{t("card.quick.veg")}</span>}
                  {data.milletType && <span className="pill bg-grain-100 text-grain-700">{milletLabel(t, data.milletType)}</span>}
                </div>
                {data.bought30 && <p className="text-sm font-bold text-[#a3305c]">{t("card.bought", { count: data.bought30 })}</p>}
                <p className="text-sm text-ink-soft">{data.shortDesc}</p>
                {v && (
                  <div className="grid gap-0.5">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="tnum font-display text-2xl font-bold">{rupees(v.pricePaise)}</span>
                      {off > 0 && <><span className="tnum text-sm text-ink-faint">{t("common.mrp")} <s>{rupees(v.mrpPaise)}</s></span><span className="pill bg-grain-500 text-ink">{t("common.off", { pct: off })}</span></>}
                    </div>
                    <span className="tnum text-xs text-ink-soft">{t("card.quick.inclTax")}{pricePerKg(v.pricePaise, v.netGrams) ? ` · ${pricePerKg(v.pricePaise, v.netGrams)}` : ""}</span>
                  </div>
                )}
                {data.variants.length > 1 && (
                  <fieldset className="grid gap-2">
                    <legend className="label">{t("card.quick.pack")}</legend>
                    <div className="flex flex-wrap gap-2">
                      {data.variants.map((x) => (
                        <button key={x.id} type="button" onClick={() => setVid(x.id)} aria-pressed={x.id === vid}
                          className={`rounded-2xl border-2 px-3 py-1.5 text-left text-sm ${x.id === vid ? "border-leaf-700 bg-leaf-50" : "border-line hover:border-leaf-500"} ${x.inStock ? "" : "opacity-60"}`}>
                          <span className="block font-semibold">{x.label}</span>
                          <span className="tnum text-xs text-ink-soft">{rupees(x.pricePaise)}{x.inStock ? "" : ` · ${t("common.outOfStock")}`}</span>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}
                {v && <p className={`text-sm font-bold ${!v.inStock ? "text-[#c2502b]" : v.left ? "text-grain-700" : "text-leaf-700"}`}>{!v.inStock ? t("common.outOfStock") : v.left ? t("common.onlyLeft", { count: v.left }) : t("common.inStock")}</p>}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {v?.inStock ? (
                    <button type="button" className="btn-primary flex-1 py-3" onClick={() => { onClose(); add(v.id, 1, { name: data.name, variantLabel: v.label, pricePaise: v.pricePaise }); }}>{t("common.addToCart")}</button>
                  ) : (
                    <Link href={`/p/${data.slug}#notify`} className="btn-ghost flex-1">{t("card.quick.notify")}</Link>
                  )}
                  <CompareToggle slug={data.slug} name={data.name} />
                </div>
                <Link href={`/p/${data.slug}`} className="text-sm font-bold text-leaf-700 underline underline-offset-2">{t("card.quick.details")} →</Link>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
