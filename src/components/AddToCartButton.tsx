"use client";

import { useCart, type CartItemInfo } from "./cart";
import { useT } from "@/i18n/client";

export function AddToCartButton({ variantId, qty = 1, disabled, className, info, children, label }: {
  variantId: string; qty?: number; disabled?: boolean; className?: string; info?: CartItemInfo;
  /** Shorter visible content (e.g. "+ Add" on product cards); `label` then gives the full accessible name. */
  children?: React.ReactNode; label?: string;
}) {
  const { add } = useCart();
  const t = useT();
  return (
    <button type="button" className={className} disabled={disabled} aria-label={!disabled && children ? label : undefined} onClick={() => add(variantId, qty, info)}>
      {disabled ? t("common.outOfStock") : children ?? t("common.addToCart")}
    </button>
  );
}
