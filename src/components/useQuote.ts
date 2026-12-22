"use client";

import { useEffect, useState } from "react";
import type { Quote } from "@/lib/catalog/pricing";
import type { CartLine } from "./cart";

/** Asks the server to price the cart. Re-runs when the cart, coupon or payment method changes. */
export function useQuote(lines: CartLine[], ready: boolean, opts: { couponCode?: string; paymentMethod?: string; pincode?: string; state?: string; redeemPoints?: number; checkout?: boolean; giftWrap?: boolean; useWallet?: boolean; guest?: boolean; express?: boolean } = {}) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify([lines, opts.couponCode, opts.paymentMethod, opts.pincode, opts.state, opts.redeemPoints, opts.giftWrap, opts.useWallet, opts.guest, opts.express]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setLoading(true);
    fetch("/api/cart/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines, ...opts }),
    })
      .then((r) => r.json())
      .then((q) => !cancelled && setQuote(q))
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);

  return { quote, loading };
}
