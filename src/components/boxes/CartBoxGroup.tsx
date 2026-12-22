"use client";

import Link from "next/link";
import type { PricedLine } from "@/lib/catalog/pricing";
import type { QuoteBox } from "@/lib/catalog/bundles";
import { rupees } from "@/lib/core/money";
import { useT } from "@/i18n/client";
import { quoteText } from "../cartText";


/**
 * One build-your-own box in the cart drawer or checkout summary: its packs (no quantity steppers:
 * a box is changed in the builder), the box price and saving, or why it doesn't qualify.
 */
export function CartBoxGroup({
  box,
  lines,
  onRemove,
  onNavigate,
  compact = false,
}: {
  box: QuoteBox;
  lines: PricedLine[];
  onRemove?: () => void;
  onNavigate?: () => void;
  compact?: boolean;
}) {
  const t = useT();
  const sum = lines.reduce((s, l) => s + l.linePaise, 0);
  return (
    <div className={`grid gap-2 rounded-2xl border-2 border-dashed border-lilac-300 bg-lilac-100/50 ${compact ? "p-3" : "p-3.5"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="grid min-w-0">
          <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#6b4fc4]">
            <span aria-hidden>🎁 </span>{t("cart.box.kicker")}
          </span>
          <span className="font-display font-bold leading-snug">{box.name}</span>
          <span className="tnum text-xs text-ink-soft">{box.boxSize ? t("cart.box.packsOf", { units: box.units, size: box.boxSize }) : t("cart.box.packs", { count: box.units })}</span>
        </div>
        {(onRemove || box.slug) && (
          <div className="flex shrink-0 items-center gap-1">
            {box.slug && (
              <Link
                href={`/boxes/${box.slug}?edit=${encodeURIComponent(box.bundleKey)}`}
                onClick={onNavigate}
                className="rounded-full px-2.5 py-1 text-xs font-bold text-leaf-700 underline-offset-2 hover:bg-white hover:underline"
                aria-label={t("cart.box.editLabel", { name: box.name })}
              >
                {t("cart.box.edit")}
              </Link>
            )}
            {onRemove && (
              <button type="button" onClick={onRemove} className="rounded-full px-2.5 py-1 text-xs font-bold text-[#c2502b] hover:bg-white" aria-label={t("cart.box.removeLabel", { name: box.name })}>
                {t("cart.box.remove")}
              </button>
            )}
          </div>
        )}
      </div>
      <ul className="grid gap-1 text-sm">
        {lines.map((l) => (
          <li key={l.key ?? l.variantId} className="flex justify-between gap-3">
            <span className="min-w-0">{l.productName} <span className="text-ink-faint">· {l.variantLabel} × {l.qty}</span></span>
            <span className="tnum shrink-0 text-ink-soft">{rupees(l.linePaise)}</span>
          </li>
        ))}
      </ul>
      {box.complete && box.discountPaise > 0 ? (
        <div className="flex items-baseline justify-between gap-2 border-t border-lilac-300 pt-2 text-sm">
          <span className="font-semibold">{t("cart.box.boxPrice")}</span>
          <span className="tnum">
            <s className="mr-1.5 text-xs text-ink-faint">{rupees(sum)}</s>
            <b>{rupees(sum - box.discountPaise)}</b>
            <span className="block text-right text-xs font-bold text-leaf-700">{t("cart.box.youSave", { amount: rupees(box.discountPaise) })}</span>
          </span>
        </div>
      ) : box.note ? (
        <p className="rounded-lg bg-grain-50 px-2.5 py-1.5 text-xs font-semibold text-grain-700" role="status">{quoteText(t, box.note)}</p>
      ) : null}
    </div>
  );
}

/** Splits quote lines into loose packs and boxes (in the order the boxes appear in the quote). */
export function groupQuoteLines(lines: PricedLine[], boxes: QuoteBox[] | undefined) {
  const loose = lines.filter((l) => !l.bundleKey);
  const groups = (boxes ?? []).map((box) => ({ box, lines: lines.filter((l) => l.bundleKey === box.bundleKey) }));
  return { loose, groups };
}

