"use client";

import Link from "next/link";
import { useCart } from "@/components/cart";
import { ProductImage } from "@/components/ProductImage";
import { rupees } from "@/lib/core/money";
import { useT } from "@/i18n/client";

export type BuyAgainItem = {
  variantId: string;
  slug: string;
  name: string;
  label: string;
  pricePaise: number;
  imageColor: string;
  imageUrl: string | null;
  inStock: boolean;
};

/** The customer's most-ordered products, each with a one-tap "Add" (one unit of the pack they usually buy). */
export function BuyAgainRow({ items }: { items: BuyAgainItem[] }) {
  const { add } = useCart();
  const t = useT();
  return (
    <ul className="no-scrollbar -mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1 sm:grid sm:grid-cols-3 sm:overflow-visible xl:grid-cols-4">
      {items.map((it) => (
        <li key={it.variantId} className="card grid w-40 shrink-0 snap-start content-start gap-2 p-3 sm:w-auto">
          <Link href={`/p/${it.slug}`} className="grid gap-2">
            <ProductImage name={it.name} color={it.imageColor} imageUrl={it.imageUrl} compact />
            <span className="text-sm font-semibold leading-snug">{it.name}</span>
          </Link>
          <span className="text-xs text-ink-soft">{it.label}</span>
          <div className="flex items-center justify-between gap-2">
            <span className="tnum text-sm font-semibold">{rupees(it.pricePaise)}</span>
            {it.inStock ? (
              <button type="button" className="btn-primary px-3 py-1.5" onClick={() => add(it.variantId, 1, { name: it.name, variantLabel: it.label })} aria-label={t("account.buyAgain.addAria", { name: it.name, label: it.label })}>
                {t("account.buyAgain.add")}
              </button>
            ) : (
              <span className="text-xs text-ink-faint">{t("common.outOfStock")}</span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
