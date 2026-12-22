"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { rupees } from "@/lib/core/money";
import { useT } from "@/i18n/client";

type Line = { variantId: string; qty: number; bundleId?: string | null; bundleKey?: string | null };
type Summary = { ready: true; addressLine: string; method: "ONLINE" | "COD"; totalPaise: number; problems: string[] };

// One status request per page view, shared by every button on the page.
let status: Promise<{ ready: boolean }> | null = null;
const readyCheck = () => (status ??= fetch("/api/checkout/one-tap", { cache: "no-store" }).then((r) => r.json()).catch(() => ({ ready: false })));

/**
 * "Buy now" for signed-in customers with a saved address (src/lib/auth/oneTapRules.ts). Shows where it goes
 * and how it's paid; one tap places the order for exactly the amount shown. Renders nothing otherwise.
 */
export function OneTapBuy({ lines, label = "buyNow", onPlaced, className = "" }: { lines: Line[]; label?: "buyNow" | "placeOrder"; onPlaced?: () => void; className?: string }) {
  const t = useT();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [sum, setSum] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const key = JSON.stringify(lines);
  const live = useRef(key);
  live.current = key;

  useEffect(() => { readyCheck().then((s) => setReady(!!s.ready)); }, []);

  useEffect(() => {
    if (!ready || !lines.length) { setSum(null); return; }
    const asked = key;
    const timer = setTimeout(() => {
      fetch("/api/checkout/one-tap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines: JSON.parse(asked), preview: true }) })
        .then((r) => r.json())
        .then((j) => { if (live.current === asked) setSum(j?.ready && !j.problems?.length ? j : null); })
        .catch(() => setSum(null));
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key]);

  if (!ready || !sum) return null;

  async function buy(confirmSimilar = false) {
    if (!sum) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/checkout/one-tap", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines, expectTotalPaise: sum.totalPaise, confirmSimilar }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.next) {
        onPlaced?.();
        router.push(j.next);
        return;
      }
      if (j.code === "similar_order" && !confirmSimilar) {
        if (window.confirm(t("checkout.similar.warning", { number: j.number, minutes: j.minutes }))) return buy(true);
        setBusy(false);
        return;
      }
      if (j.code === "price_changed" && j.ready) {
        setSum(j);
        setMsg(t("checkout.oneTap.priceChanged", { amount: rupees(j.totalPaise) }));
      } else setMsg(j.error || t("checkout.oneTap.unavailable"));
    } catch {
      setMsg(t("checkout.error"));
    }
    setBusy(false);
  }

  return (
    <div className={`grid gap-1 ${className}`}>
      <button type="button" className="btn-ghost w-full py-3 text-base font-semibold" disabled={busy} onClick={() => buy()}>
        {busy ? t("checkout.oneTap.placing") : t(`checkout.oneTap.${label}`, { amount: rupees(sum.totalPaise) })}
      </button>
      <p className="text-xs text-ink-soft">
        {t("checkout.oneTap.deliverTo", { address: sum.addressLine })} · {sum.method === "COD" ? t("checkout.oneTap.payCod") : t("checkout.oneTap.payOnline")} ·{" "}
        <Link href="/checkout" className="underline">{t("checkout.oneTap.change")}</Link>
      </p>
      {msg && <p role="status" className="text-sm text-red-700">{msg}</p>}
    </div>
  );
}
