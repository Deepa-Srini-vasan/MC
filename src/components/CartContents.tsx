"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useCart } from "./cart";
import { OneTapBuy } from "./OneTapBuy";
import { useQuote } from "./useQuote";
import { rupees } from "@/lib/core/money";
import { ProductImage } from "./ProductImage";
import { QtyStepper } from "./QtyStepper";
import { OfferNudgeBar } from "./OfferNudgeBar";
import { CartUpsell } from "./CartUpsell";
import { UpdateCartButton } from "./UpdateCartButton";
import { CartBoxGroup, groupQuoteLines } from "./boxes/CartBoxGroup";
import { useT } from "@/i18n/client";
import { msgText, quoteText, rich } from "./cartText";

type Size = { variantId: string; label: string; pricePaise: number; inStock: boolean };

/** Pack sizes on sale for the products in the cart (for the size picker). */
function useSizes(productIds: string[]) {
  const [sizes, setSizes] = useState<Record<string, Size[]>>({});
  const key = [...new Set(productIds)].sort().join(",");
  useEffect(() => {
    if (!key) return;
    let live = true;
    fetch(`/api/products/sizes?ids=${key}`).then((r) => (r.ok ? r.json() : {})).then((d) => live && setSizes(d)).catch(() => {});
    return () => { live = false; };
  }, [key]);
  return sizes;
}

/**
 * Cart lines, offers and totals: shared by the slide-out cart (layout "drawer") and the full cart page (layout "page").
 */
export function CartContents({ layout, active, onNavigate }: { layout: "drawer" | "page"; active: boolean; onNavigate?: () => void }) {
  const { lines, ready, setQty, changeSize, notice, removeBox, clear } = useCart();
  const { quote, loading, failed, retry } = useQuote(lines, ready && active);
  const t = useT();
  const nav = () => onNavigate?.();
  const { loose, groups } = groupQuoteLines(quote?.lines ?? [], quote?.boxes);
  const sizes = useSizes(loose.map((l) => l.productId));
  const page = layout === "page";

  if (ready && lines.length === 0) {
    return (
      <div className="grid flex-1 place-items-center p-8 text-center">
        <div className="grid gap-3">
          <p className="text-ink-soft">{t("cart.empty")}</p>
          <Link href="/c/all" onClick={nav} className="btn-primary">{t("cart.shopAll")}</Link>
        </div>
      </div>
    );
  }
  const remaining = quote ? quote.freeShippingAbovePaise - (quote.subtotalPaise - quote.discountPaise) : 0;
  const progress = quote ? (quote.freeShippingAbovePaise > 0 ? Math.min(100, ((quote.subtotalPaise - quote.discountPaise) / quote.freeShippingAbovePaise) * 100) : 100) : 0;
  const nudge = quote?.offerNudges?.[0];
  const offers = (quote?.offersApplied ?? []).filter((o) => o.discountPaise > 0);
  const px = page ? "" : "px-5";

  const noticeEl = notice && <p className={`${page ? "" : "mx-5"} mt-3 rounded-lg bg-grain-50 px-3 py-2 text-sm text-grain-700`} role="status">{msgText(t, notice)}</p>;
  const shipBar = quote && quote.lines.length > 0 && (
    <div className={`${page ? "card p-4" : "border-b border-line px-5 py-3"} text-sm`}>
      {remaining > 0 ? (
        <p>{rich(t("cart.freeShipAdd"), { amount: <b className="tnum">{rupees(remaining)}</b> })}</p>
      ) : (
        <p className="font-semibold text-leaf-700">{t("cart.freeShipGot")}</p>
      )}
      <div className="mt-2 h-1.5 rounded-full bg-leaf-100">
        <div className="h-full rounded-full bg-leaf-500" style={{ width: `${progress}%` }} />
      </div>
      {nudge && <OfferNudgeBar nudge={nudge} />}
    </div>
  );
  const list: ReactNode = (
    <ul className={`divide-y divide-line ${page ? "card px-5" : "flex-1 overflow-y-auto px-5"}`}>
      {groups.map((g) => (
        <li key={g.box.bundleKey} className="py-4">
          <CartBoxGroup box={g.box} lines={g.lines} onRemove={() => removeBox(g.box.bundleKey)} onNavigate={nav} />
        </li>
      ))}
      {loose.map((l) => {
        const opts = sizes[l.productId] ?? [];
        return (
          <li key={l.key ?? l.variantId} className="flex gap-3 py-4">
            <Link href={`/p/${l.productSlug}`} onClick={nav} className={`${page ? "w-24" : "w-20"} shrink-0`}>
              <ProductImage name={l.productName} color={l.imageColor} imageUrl={l.imageUrl} compact className="!rounded-xl !object-contain bg-[#fdf6e9]" />
            </Link>
            <div className="grid min-w-0 flex-1 gap-1">
              <Link href={`/p/${l.productSlug}`} onClick={nav} className="font-semibold leading-snug hover:text-leaf-700">{l.productName}</Link>
              {opts.length > 1 ? (
                <label className="flex items-center gap-2 text-xs text-ink-soft">
                  <span className="sr-only">{t("cart.size")}</span>
                  <select value={l.variantId} onChange={(e) => changeSize(l.variantId, e.target.value)} className="input !w-auto !py-1 !text-xs">
                    {opts.map((o) => (
                      <option key={o.variantId} value={o.variantId} disabled={!o.inStock && o.variantId !== l.variantId}>
                        {o.label} · {rupees(o.pricePaise)}{o.inStock ? "" : ` · ${t("cart.soldOut")}`}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span className="text-xs text-ink-soft">{l.variantLabel}</span>
              )}
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <QtyStepper value={l.qty} max={l.available} onChange={(q) => setQty(l.variantId, q)} />
                  {page && <button type="button" onClick={() => setQty(l.variantId, 0)} className="text-xs text-ink-soft underline">{t("cart.remove")}</button>}
                </div>
                <span className="tnum font-semibold">{rupees(l.linePaise)}</span>
              </div>
            </div>
          </li>
        );
      })}
      {(quote?.freeGifts ?? []).map((g) => (
        <li key={`gift-${g.variantId}`} className="flex gap-3 py-4">
          <div className="w-20 shrink-0"><ProductImage name={g.productName} color={g.imageColor} imageUrl={g.imageUrl} compact className="!rounded-xl !object-contain bg-[#fdf6e9]" /></div>
          <div className="grid min-w-0 flex-1 gap-1">
            <span className="font-semibold leading-snug">{g.productName}</span>
            <span className="text-xs text-ink-soft">{g.variantLabel} · {t("cart.qtyN", { count: g.qty })}</span>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <span className="pill bg-grain-100 text-grain-700">{t("cart.freeGift")}</span>
              <span className="tnum font-semibold"><span className="sr-only">{t("cart.price")} </span>₹0 <span className="text-xs font-normal text-ink-faint line-through">{rupees(g.mrpPaise * g.qty)}</span></span>
            </div>
          </div>
        </li>
      ))}
      {loading && !quote && <li className="py-8 text-center text-sm text-ink-soft">{t("common.loading")}</li>}
      {!page && <li className="py-4 empty:hidden"><CartUpsell placement="drawer" onNavigate={nav} /></li>}
    </ul>
  );
  const problems = (
    <>
      {failed && !loading && (
        <p className={`${px ? "mx-5" : ""} mb-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800`} role="alert">
          {t("common.networkError")} <button type="button" className="font-semibold underline" onClick={retry}>{t("common.retry")}</button>
        </p>
      )}
      {quote?.problems.map((p) => (
        <p key={p} className={`${px ? "mx-5" : ""} mb-2 rounded-lg bg-grain-50 px-3 py-2 text-xs text-grain-700`}>{quoteText(t, p)}</p>
      ))}
      {quote && quote.problems.length > 0 && <div className={`${px ? "mx-5" : ""} mb-2`}><UpdateCartButton quote={quote} busy={loading || failed} /></div>}
    </>
  );
  const summary = (
    <div className={`grid gap-3 ${page ? "card p-5" : "border-t border-line px-5 py-4"}`}>
      {page && <h2 className="text-lg font-bold">{t("cart.summary")}</h2>}
      <div className="flex justify-between text-sm">
        <span>{t("common.subtotal")}</span>
        <span className="tnum font-semibold">{quote ? rupees(quote.subtotalPaise) : "…"}</span>
      </div>
      {offers.map((o) => (
        <div key={o.id} className="flex justify-between gap-3 text-sm text-leaf-700">
          <span className="min-w-0">{t("cart.offer", { label: o.label })}</span>
          <span className="tnum shrink-0 font-semibold">−{rupees(o.discountPaise)}</span>
        </div>
      ))}
      {groups.filter((g) => g.box.complete && g.box.discountPaise > 0).map((g) => (
        <div key={g.box.bundleKey} className="flex justify-between gap-3 text-sm text-leaf-700">
          <span className="min-w-0">{t("cart.box.saving", { name: g.box.name })}</span>
          <span className="tnum shrink-0 font-semibold">−{rupees(g.box.discountPaise)}</span>
        </div>
      ))}
      {quote && quote.mrpTotalPaise > quote.subtotalPaise && (
        <p className="text-xs font-semibold text-leaf-700">{t("cart.youSaveMrp", { amount: rupees(quote.mrpTotalPaise - quote.subtotalPaise) })}</p>
      )}
      <p className="text-xs text-ink-soft">{t("cart.taxNote")}</p>
      {quote && quote.subtotalPaise < (quote.minOrderPaise ?? 0) && (
        <p className="rounded-lg bg-grain-50 px-3 py-2 text-xs" role="status">{t("checkout.summary.minOrder", { min: rupees(quote.minOrderPaise), more: rupees(quote.minOrderPaise - quote.subtotalPaise) })}</p>
      )}
      <Link href="/checkout" onClick={nav} className="btn-primary w-full py-3 text-center text-base">{t("cart.checkout")}</Link>
      {active && <OneTapBuy lines={lines} label="placeOrder" onPlaced={() => { clear(); nav(); }} />}
      {page && <Link href="/c/all" className="text-center text-sm text-ink-soft underline">{t("cart.continue")}</Link>}
    </div>
  );

  if (page) {
    return (
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="grid content-start gap-4">
          {noticeEl}
          {shipBar}
          {list}
          {problems}
          <CartUpsell placement="drawer" />
        </div>
        <div className="lg:sticky lg:top-24 lg:self-start">{summary}</div>
      </div>
    );
  }
  return (
    <>
      {noticeEl}
      {shipBar}
      {list}
      {problems}
      {summary}
    </>
  );
}
