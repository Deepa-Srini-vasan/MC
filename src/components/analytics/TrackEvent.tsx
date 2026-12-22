"use client";

import { useEffect } from "react";
import { track, trackOnce, type AnalyticsItem } from "@/lib/marketing/analytics";

type Props = {
  event: "view_item" | "begin_checkout" | "purchase";
  /** Value in rupees. */
  value?: number;
  items: AnalyticsItem[];
  transactionId?: string;
  shipping?: number;
  tax?: number;
  /** When set, the event is sent at most once per key on this browser. */
  onceKey?: string;
};

// Dev Strict Mode runs effects twice; skip an identical event fired again within a moment.
const recent = new Map<string, number>();

/** Sends one analytics event when it mounts (no-op without consent). Product/order data only, no personal data. */
export function TrackEvent({ event, value, items, transactionId, shipping, tax, onceKey }: Props) {
  const sig = JSON.stringify([event, value, items, transactionId, onceKey]);
  useEffect(() => {
    const t = recent.get(sig);
    if (t && Date.now() - t < 2000) return;
    recent.set(sig, Date.now());
    const params = { currency: "INR" as const, value, items, transaction_id: transactionId, shipping, tax };
    if (onceKey) trackOnce(onceKey, event, params);
    else track(event, params);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  return null;
}
