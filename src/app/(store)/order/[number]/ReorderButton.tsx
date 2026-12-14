"use client";

import { useState } from "react";
import { useCart } from "@/components/cart";
import type { ReorderResponse } from "@/app/api/orders/reorder/route";
import { useT } from "@/i18n/client";
import { apiText } from "../../account/rich";

/** English skip reasons sent by /api/orders/reorder → order.reorder.reason.* */
const SKIP_REASON: Record<string, "gone" | "out" | "inCart" | undefined> = { "no longer sold": "gone", "out of stock": "out", "already in your cart": "inCart" };

/**
 * "Buy again": asks the server which items from this order are still on sale and in stock
 * (quantities capped to stock), adds them to the cart and opens it, noting anything skipped.
 */
export function ReorderButton({ number, className = "btn-primary", label: labelProp }: { number: string; className?: string; label?: string }) {
  const { addMany, lines } = useCart();
  const t = useT();
  const label = labelProp ?? t("order.reorder.label");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function buyAgain() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/orders/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ number, cart: lines }),
      });
      const j = (await res.json()) as ReorderResponse & { error?: string };
      if (!res.ok) return setError(apiText(t, j, t("order.reorder.error")));
      const why = (r: string) => {
        const part = /^only (\d+) added/.exec(r);
        if (part) return t("order.reorder.reason.partial", { count: part[1] });
        const k = SKIP_REASON[r];
        return k ? t(`order.reorder.reason.${k}`) : r;
      };
      const message = j.skipped?.length
        ? `${j.lines.length ? t("order.reorder.addedSome") : t("order.reorder.nothingAdded")} ${j.skipped.map((s) => t("order.reorder.skippedLine", { name: s.name, reason: why(s.reason) })).join("; ")}.`
        : j.message;
      addMany(j.lines, message);
    } catch {
      setError(t("order.reorder.error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-grid gap-1">
      <button type="button" className={className} onClick={buyAgain} disabled={busy} aria-label={t("order.reorder.aria", { label, number })}>
        {busy ? t("common.adding") : label}
      </button>
      {error && <span className="text-xs text-red-700" role="alert">{error}</span>}
    </span>
  );
}
