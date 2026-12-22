"use client";

import { useCallback, useEffect, useState } from "react";
import { useT } from "@/i18n/client";

type Status = { on: boolean; publicKey: string | null; subscribed: boolean; orders: boolean | null; offers: boolean | null; linked: boolean };
type View = "hidden" | "off" | "on" | "blocked" | "ios";

const keyBytes = (b64u: string) => {
  const s = atob(b64u.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64u.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** "Turn on notifications" card: order updates and offers by browser push (src/lib/messaging/webPush.ts). */
export function PushOptIn({ signedIn, className = "" }: { signedIn: boolean; className?: string }) {
  const t = useT();
  const [view, setView] = useState<View>("hidden");
  const [status, setStatus] = useState<Status | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const reg = supported() ? await navigator.serviceWorker.getRegistration("/") : undefined;
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    const r = await fetch(`/api/push/subscribe${sub ? `?endpoint=${encodeURIComponent(sub.endpoint)}` : ""}`).then((x) => x.json() as Promise<Status>).catch(() => null);
    if (!r?.on) return setView("hidden");
    setStatus(r);
    setEndpoint(sub?.endpoint ?? null);
    if (!supported()) return setView(isIos() && !standalone() ? "ios" : "hidden");
    if (sub && r.subscribed) {
      // Subscribed before signing in: link this browser to the account so order updates arrive too.
      if (signedIn && !r.linked) {
        await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON() }) }).catch(() => {});
        setStatus({ ...r, linked: true, orders: r.orders ?? true });
      }
      return setView("on");
    }
    setView(Notification.permission === "denied" ? "blocked" : "off");
  }, [signedIn]);

  useEffect(() => { void load(); }, [load]);

  async function turnOn() {
    if (!status?.publicKey) return;
    setBusy(true);
    setMsg(null);
    try {
      if (process.env.NODE_ENV !== "production" && !(await navigator.serviceWorker.getRegistration("/"))) {
        setMsg(t("account.push.devOnly"));
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setView(perm === "denied" ? "blocked" : "off"); return; }
      const reg = (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(status.publicKey) }));
      const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON() }) });
      if (!res.ok) throw new Error(String(res.status));
      await load();
    } catch {
      setMsg(t("account.push.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await fetch("/api/push/subscribe", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function toggle(field: "orders" | "offers", value: boolean) {
    if (!endpoint) return;
    setStatus((s) => (s ? { ...s, [field]: value } : s));
    await fetch("/api/push/subscribe", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint, [field]: value }) }).catch(() => {});
  }

  if (view === "hidden") return null;
  return (
    <section className={`card grid gap-2 p-5 text-sm ${className}`} aria-labelledby="push-h">
      <h2 id="push-h" className="flex items-center gap-2 font-bold"><svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5 text-leaf-700" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>{t("account.push.title")}</h2>
      {view === "ios" && <p className="text-ink-soft">{t("account.push.ios")}</p>}
      {view === "blocked" && <p className="text-ink-soft">{t("account.push.blocked")}</p>}
      {view === "off" && (
        <>
          <p className="text-ink-soft">{t("account.push.intro")}</p>
          <button type="button" onClick={turnOn} disabled={busy} className="btn-primary justify-self-start">{busy ? t("account.push.working") : t("account.push.turnOn")}</button>
        </>
      )}
      {view === "on" && status && (
        <>
          <p className="text-leaf-700">{t("account.push.on")}</p>
          <div className="flex flex-wrap gap-4">
            {status.linked ? (
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!status.orders} onChange={(e) => toggle("orders", e.target.checked)} className="accent-leaf-700" />{t("account.push.orders")}</label>
            ) : signedIn ? null : <p className="text-xs text-ink-soft">{t("account.push.signInForOrders")}</p>}
            <label className="flex items-center gap-2"><input type="checkbox" checked={!!status.offers} onChange={(e) => toggle("offers", e.target.checked)} className="accent-leaf-700" />{t("account.push.offers")}</label>
          </div>
          <button type="button" onClick={turnOff} disabled={busy} className="justify-self-start text-xs text-ink-soft underline">{t("account.push.turnOff")}</button>
        </>
      )}
      {msg && <p role="status" className="text-xs text-red-700">{msg}</p>}
    </section>
  );
}
