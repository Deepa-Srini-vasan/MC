"use client";

import Script from "next/script";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/i18n/client";
import { apiText, rich } from "@/components/cartText";

declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: () => void) => void };
    Cashfree?: (opts: { mode: "sandbox" | "production" }) => { checkout: (opts: { paymentSessionId: string; redirectTarget?: string }) => Promise<{ error?: { message?: string } }> };
  }
}

type Gateway = "RAZORPAY" | "CASHFREE";
const LABEL: Record<Gateway, string> = { RAZORPAY: "Razorpay", CASHFREE: "Cashfree" };

/**
 * `gateways`: the buttons to show (one, or all when customers may choose). `fallbacks`: every configured
 * gateway in order; if one can't open, the next is offered.
 */
export function PayClient({ number, mode, amountLabel, gateways = [], fallbacks = [], notice }: {
  number: string; mode: "gateway" | "test" | "none"; amountLabel?: string;
  gateways?: Gateway[]; fallbacks?: Gateway[]; notice?: string | null;
}) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(notice ?? null);
  const [failed, setFailed] = useState<Gateway[]>([]);
  const next = failed.length ? fallbacks.find((g) => !failed.includes(g)) : undefined;
  const fail = (g: Gateway, msg: string) => { setBusy(false); setFailed((f) => (f.includes(g) ? f : [...f, g])); setError(msg); };

  async function cashfree() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/payments/cashfree", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ number }) }).catch(() => null);
    const o = await res?.json().catch(() => null);
    if (!res?.ok || !o?.sessionId || !window.Cashfree) return fail("CASHFREE", o?.error ? apiText(t, o) : t("checkout.pay.windowFailed"));
    // Cashfree's page opens in this tab and comes back to /api/payments/cashfree/return.
    const r = await window.Cashfree({ mode: o.mode }).checkout({ paymentSessionId: o.sessionId, redirectTarget: "_self" }).catch(() => ({ error: {} }));
    if (r?.error) fail("CASHFREE", t("checkout.pay.windowFailed"));
  }
  const start = (g: Gateway) => (g === "CASHFREE" ? cashfree() : razorpay());
  const label = (g: Gateway) => (gateways.length > 1 || failed.length ? t("checkout.pay.payVia", { gateway: LABEL[g] }) : amountLabel ? t("checkout.pay.payAmount", { amount: amountLabel }) : t("checkout.pay.payGeneric"));

  async function test(outcome: "success" | "fail") {
    setBusy(true);
    await fetch("/api/payments/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ number, outcome }) });
    setBusy(false);
    if (outcome === "success") router.push(`/order/${number}`);
    else setError(t("checkout.pay.failed"));
  }

  async function razorpay() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/payments/razorpay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ number }) }).catch(() => null);
    const o = await res?.json().catch(() => null);
    if (!res?.ok || !o || !window.Razorpay) return fail("RAZORPAY", o?.error ? apiText(t, o) : t("checkout.pay.windowFailed"));
    const rzp = new window.Razorpay({
      key: o.key,
      amount: o.amount,
      currency: "INR",
      order_id: o.gatewayOrderId,
      // Subscription first box: also sets up UPI AutoPay for renewals.
      ...(o.recurring ? { customer_id: o.customerId, recurring: "1" } : {}),
      name: "Nutri Foodzee",
      description: t("checkout.pay.rzpDescription", { number }),
      prefill: { name: o.name, contact: o.contact, email: o.email },
      theme: { color: "#2f5422" },
      handler: async (resp: Record<string, string>) => {
        const v = await fetch("/api/payments/razorpay/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(resp) }).catch(() => null);
        if (v?.ok) router.push(`/order/${number}`);
        else setError(t("checkout.pay.notConfirmed"));
      },
      modal: { ondismiss: () => setBusy(false) },
    });
    rzp.on("payment.failed", () => setError(t("checkout.pay.failed")));
    rzp.open();
  }

  return (
    <div className="grid gap-3">
      {mode === "gateway" && (
        <>
          {fallbacks.includes("RAZORPAY") && <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" />}
          {fallbacks.includes("CASHFREE") && <Script src="https://sdk.cashfree.com/js/v3/cashfree.js" strategy="afterInteractive" />}
          {gateways.length > 1 && <p className="text-sm font-semibold">{t("checkout.pay.chooseGateway")}</p>}
          {gateways.map((g, i) => (
            <button key={g} className={`${i === 0 ? "btn-primary" : "btn-ghost"} py-3 text-center text-base`} onClick={() => start(g)} disabled={busy}>
              {busy ? t("checkout.pay.opening") : label(g)}
            </button>
          ))}
          {next && !gateways.includes(next) && (
            <div className="grid gap-2 border-t border-line pt-3">
              <p className="text-sm">{t("checkout.pay.tryOther", { gateway: LABEL[failed[failed.length - 1]], other: LABEL[next] })}</p>
              <button className="btn-primary py-3 text-center text-base" onClick={() => start(next)} disabled={busy}>{busy ? t("checkout.pay.opening") : t("checkout.pay.payVia", { gateway: LABEL[next] })}</button>
            </div>
          )}
        </>
      )}
      {mode === "test" && (
        <>
          <p className="rounded-lg bg-grain-50 px-3 py-2 text-sm text-grain-700">
            {rich(t("checkout.pay.testMode"), { file: <code>.env</code> })}
          </p>
          <button className="btn-primary py-3" onClick={() => test("success")} disabled={busy}>{t("checkout.pay.simulateSuccess")}</button>
          <button className="btn-ghost" onClick={() => test("fail")} disabled={busy}>{t("checkout.pay.simulateFail")}</button>
        </>
      )}
      {mode === "none" && <p className="text-sm text-red-700">{t("checkout.pay.notSetUp")}</p>}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
    </div>
  );
}
