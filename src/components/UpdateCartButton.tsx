"use client";

import type { Quote } from "@/lib/catalog/pricing";
import { useT } from "@/i18n/client";
import { useCart } from "./cart";
import { sellableLines } from "./sellableLines";

/**
 * Shown under "Only 2 left" / "no longer available" notes: makes the cart match what can be sold, so checkout
 * isn't blocked by a pack the customer can't see (sold-out and withdrawn packs aren't listed in the cart).
 */
export function UpdateCartButton({ quote, busy }: { quote: Quote; busy?: boolean }) {
  const t = useT();
  const { replace } = useCart();
  if (!quote.problems.length) return null;
  return (
    <button type="button" className="btn-ghost justify-self-start px-4 py-2 text-sm" disabled={busy} onClick={() => replace(sellableLines(quote.lines))}>
      {t("cart.updateCart")}
    </button>
  );
}
