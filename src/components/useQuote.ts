"use client";

import { useEffect, useState } from "react";
import type { Quote } from "@/lib/catalog/pricing";
import type { CartLine } from "./cart";

/**
 * Asks the server to price the cart. Re-runs when the cart, coupon or payment method changes.
 * `failed`: the last request didn't bring a price (offline, or refused as too many requests), so any
 * quote still shown is out of date; `retry` asks again.
 */
export function useQuote(lines: CartLine[], ready: boolean, opts: { couponCode?: string; paymentMethod?: string; pincode?: string; state?: string; redeemPoints?: number; checkout?: boolean; giftWrap?: boolean; useWallet?: boolean; guest?: boolean; express?: boolean } = {}) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([lines, opts.couponCode, opts.paymentMethod, opts.pincode, opts.state, opts.redeemPoints, opts.giftWrap, opts.useWallet, opts.guest, opts.express]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    fetch("/api/cart/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines, ...opts }),
    })
      .then(async (r) => {
        // An error reply ({ error }) is not a price: never store it as the quote.
        const q = r.ok ? await r.json() : null;
        if (!Array.isArray(q?.lines)) throw new Error("No quote");
        if (!cancelled) setQuote(q);
      })
      .catch(() => !cancelled && setFailed(true))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, attempt]);

  return { quote, loading, failed, retry: () => setAttempt((n) => n + 1) };
}
