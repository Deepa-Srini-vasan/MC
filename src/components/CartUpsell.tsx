"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useCart } from "./cart";
import { ProductImage } from "./ProductImage";
import { rupees } from "@/lib/core/money";
import { useT } from "@/i18n/client";

type Suggestion = {
  id: string;
  slug: string;
  name: string;
  imageColor: string;
  imageUrl: string | null;
  variant: { id: string; label: string; pricePaise: number; mrpPaise: number };
};

/**
 * Up to 3 "goes well with your cart" suggestions with one-tap add, for the cart drawer and the
 * checkout summary. Sends only pack ids to /api/recommendations; the server returns nothing for
 * business buyers or when suggestions are off. Prices are normal retail prices for display only:
 * the checkout always re-prices on the server.
 */
export function CartUpsell({ placement, onNavigate }: { placement: "drawer" | "checkout"; onNavigate?: () => void }) {
  const t = useT();
  const { lines, ready, add } = useCart();
  const [items, setItems] = useState<Suggestion[]>([]);
  const key = useMemo(() => [...new Set(lines.map((l) => l.variantId))].sort().join(","), [lines]);

  useEffect(() => {
    if (!ready || !key) {
      setItems([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`/api/recommendations?v=${encodeURIComponent(key)}`)
        .then((r) => (r.ok ? r.json() : { cards: [] }))
        .then((r: { cards?: Suggestion[] }) => { if (!cancelled) setItems(Array.isArray(r.cards) ? r.cards.slice(0, 3) : []); })
        .catch(() => {});
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [key, ready]);

  if (!key || !items.length) return null;
  const inCheckout = placement === "checkout";

  return (
    <section aria-labelledby={`upsell-${placement}`} className={inCheckout ? "grid gap-2 rounded-xl bg-leaf-50 p-3" : "grid gap-2"}>
      <h3 id={`upsell-${placement}`} className="text-sm font-bold">{t(inCheckout ? "recs.checkoutTitle" : "recs.cartTitle")}</h3>
      <ul className="grid gap-2">
        {items.map((c) => (
          <li key={c.id} className="flex items-center gap-3">
            <Link href={`/p/${c.slug}`} onClick={onNavigate} className="w-12 shrink-0" tabIndex={-1} aria-hidden>
              <ProductImage name={c.name} color={c.imageColor} imageUrl={c.imageUrl} compact />
            </Link>
            <div className="grid min-w-0 flex-1 leading-tight">
              <Link href={`/p/${c.slug}`} onClick={onNavigate} className="truncate text-sm font-semibold hover:text-leaf-700">{c.name}</Link>
              <span className="truncate text-xs text-ink-soft">
                {c.variant.label} · <b className="tnum text-ink">{rupees(c.variant.pricePaise)}</b>
                {c.variant.mrpPaise > c.variant.pricePaise && <span className="tnum ml-1 text-ink-faint line-through"><span className="sr-only">{t("common.mrp")} </span>{rupees(c.variant.mrpPaise)}</span>}
              </span>
            </div>
            <button
              type="button"
              className="btn-ghost shrink-0 px-3 py-1.5 text-sm"
              aria-label={t("recs.addName", { name: c.name })}
              onClick={() => add(c.variant.id, 1, { name: c.name, variantLabel: c.variant.label, pricePaise: c.variant.pricePaise }, { source: "upsell", keepClosed: inCheckout })}
            >
              + {t("recs.add")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
