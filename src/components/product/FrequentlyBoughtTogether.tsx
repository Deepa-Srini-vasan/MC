"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { useCart } from "../cart";
import { ProductImage } from "../ProductImage";
import { rupees } from "@/lib/core/money";
import { useT } from "@/i18n/client";

/** One pack in the block: prices come from the server (same data as the product cards). */
export type FbtItem = {
  productId: string;
  slug: string;
  name: string;
  imageColor: string;
  imageUrl: string | null;
  variantId: string;
  variantLabel: string;
  pricePaise: number;
  mrpPaise: number;
};

/**
 * "Frequently bought together": this product (first) plus up to two others, each with a tick box,
 * the total of the ticked packs and one button that adds them all to the cart.
 */
export function FrequentlyBoughtTogether({ items }: { items: FbtItem[] }) {
  const t = useT();
  const { addMany } = useCart();
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(items.map((i) => [i.variantId, true])));
  const picked = items.filter((i) => on[i.variantId]);
  const total = picked.reduce((s, i) => s + i.pricePaise, 0);
  const mrp = picked.reduce((s, i) => s + Math.max(i.mrpPaise, i.pricePaise), 0);
  const all = picked.length === items.length;

  const addAll = () => {
    if (!picked.length) return;
    addMany(
      picked.map((i) => ({ variantId: i.variantId, qty: 1, info: { name: i.name, variantLabel: i.variantLabel, pricePaise: i.pricePaise } })),
      null,
      { source: "fbt" },
    );
  };

  return (
    <section className="card mt-14 grid gap-4 p-4 sm:p-6" aria-labelledby="fbt-h">
      <h2 id="fbt-h" className="text-xl font-bold sm:text-2xl">{t("recs.fbtTitle")}</h2>
      <div className="flex items-center gap-1.5 sm:gap-3" aria-hidden>
        {items.map((i, n) => (
          <Fragment key={i.variantId}>
            {n > 0 && <span className="text-xl font-bold text-ink-faint sm:text-2xl">+</span>}
            <Link href={`/p/${i.slug}`} tabIndex={-1} className={`w-20 shrink-0 transition sm:w-28 ${on[i.variantId] ? "" : "opacity-40"}`}>
              <ProductImage name={i.name} color={i.imageColor} imageUrl={i.imageUrl} compact />
            </Link>
          </Fragment>
        ))}
      </div>
      <ul className="grid gap-2">
        {items.map((i, n) => (
          <li key={i.variantId}>
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0 accent-leaf-700"
                checked={!!on[i.variantId]}
                onChange={(e) => setOn((s) => ({ ...s, [i.variantId]: e.target.checked }))}
                aria-label={t("recs.include", { name: i.name })}
              />
              <span className="min-w-0 flex-1">
                {n === 0 ? <b>{t("recs.thisItem")}: </b> : null}
                {n === 0 ? i.name : <Link href={`/p/${i.slug}`} className="font-semibold hover:text-leaf-700">{i.name}</Link>}
                <span className="text-ink-soft"> · {i.variantLabel}</span>
              </span>
              <span className="tnum shrink-0 font-semibold">{rupees(i.pricePaise)}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-sm">
          {t("recs.total")}:{" "}
          <b className="tnum font-display text-xl">{rupees(total)}</b>
          {mrp > total && <span className="tnum ml-2 text-sm font-semibold text-ink-faint line-through"><span className="sr-only">{t("common.mrp")} </span>{rupees(mrp)}</span>}
        </p>
        <button type="button" className="btn-primary w-full sm:w-auto" disabled={!picked.length} onClick={addAll}>
          {!picked.length ? t("recs.pickOne") : all ? t("recs.addAll", { count: picked.length }) : t("recs.addSelected", { count: picked.length })}
        </button>
      </div>
    </section>
  );
}
