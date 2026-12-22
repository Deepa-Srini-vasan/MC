"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { useT } from "@/i18n/client";
import {
  CONSENT_EVENT, OPEN_CONSENT_EVENT, initAnalytics, readConsent, track, writeConsent,
  type AnalyticsConfig, type Consent,
} from "@/lib/marketing/analytics";

/**
 * Cookie banner + GA4/Meta loader for the storefront. Renders nothing when tracking is off.
 * Scripts are added only after the customer accepts analytics (never in the server HTML).
 */
export function Analytics({ config }: { config: AnalyticsConfig | null }) {
  const [consent, setConsent] = useState<Consent | null>(null);
  const [checked, setChecked] = useState(false);
  const [open, setOpen] = useState(false);
  const [focusOnOpen, setFocusOnOpen] = useState(false);
  const reopened = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const c = readConsent();
    setConsent(c);
    setChecked(true);
    if (!c) setOpen(true);
    const onConsent = (e: Event) => setConsent((e as CustomEvent<Consent>).detail);
    const onOpen = () => {
      reopened.current = document.activeElement as HTMLElement | null;
      setFocusOnOpen(true);
      setOpen(true);
    };
    window.addEventListener(CONSENT_EVENT, onConsent);
    window.addEventListener(OPEN_CONSENT_EVENT, onOpen);
    return () => {
      window.removeEventListener(CONSENT_EVENT, onConsent);
      window.removeEventListener(OPEN_CONSENT_EVENT, onOpen);
    };
  }, []);

  const choose = useCallback((c: Consent) => {
    const wasOn = readConsent() === "analytics";
    writeConsent(c);
    setOpen(false);
    reopened.current?.focus();
    reopened.current = null;
    // Scripts already running can't be unloaded: reload so they're gone for the rest of the visit.
    if (wasOn && c === "essential") window.location.reload();
  }, []);

  if (!config) return null;
  const on = consent === "analytics";
  return (
    <>
      {on && <Loader config={config} />}
      {checked && open && <Banner onChoose={choose} focusOnOpen={focusOnOpen} onClose={consent ? () => { setOpen(false); reopened.current?.focus(); } : undefined} />}
    </>
  );
}

function Loader({ config }: { config: AnalyticsConfig }) {
  const pathname = usePathname();
  // initAnalytics must run before the first page_view so events go to the configured ids.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    initAnalytics(config);
    setReady(true);
  }, [config]);
  useEffect(() => {
    if (!ready) return;
    // Path only: query strings can carry phone numbers or tokens (e.g. tracking links).
    track("page_view", { page_path: pathname, page_location: `${location.origin}${pathname}`, page_title: document.title });
  }, [pathname, ready]);

  return (
    <>
      {config.ga4Id && <Script id="ga4" src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(config.ga4Id)}`} strategy="afterInteractive" />}
      {config.pixelId && <Script id="meta-pixel" src="https://connect.facebook.net/en_US/fbevents.js" strategy="afterInteractive" />}
    </>
  );
}

function Banner({ onChoose, onClose, focusOnOpen }: { onChoose: (c: Consent) => void; onClose?: () => void; focusOnOpen: boolean }) {
  const first = useRef<HTMLButtonElement>(null);
  const t = useT();
  useEffect(() => {
    // Don't steal focus on a first visit; do move it when the customer reopened the banner.
    if (focusOnOpen) first.current?.focus();
  }, [focusOnOpen]);
  return (
    <section
      role="region"
      aria-labelledby="cookie-h"
      aria-describedby="cookie-d"
      onKeyDown={(e) => { if (e.key === "Escape" && onClose) onClose(); }}
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-xl rounded-3xl border-2 border-grain-300 bg-[#fffaf0] p-4 text-ink shadow-[0_6px_0_rgba(42,33,72,.18)] sm:bottom-5 sm:p-5"
    >
      <div className="grid gap-3">
        <h2 id="cookie-h" className="flex items-center gap-2 font-display text-lg font-bold">
          <span aria-hidden>🍪</span> {t("footer.cookies.title")}
        </h2>
        <p id="cookie-d" className="text-sm text-ink-soft">
          {t("footer.cookies.body")}{" "}
          <Link href="/policies/privacy" className="font-semibold text-leaf-700 underline">{t("footer.policies.privacy")}</Link>
        </p>
        <div className="flex flex-wrap gap-2">
          <button ref={first} type="button" className="btn-primary px-5 py-2 text-sm" onClick={() => onChoose("analytics")}>{t("footer.cookies.accept")}</button>
          <button type="button" className="btn-ghost px-5 py-2 text-sm" onClick={() => onChoose("essential")}>{t("footer.cookies.essential")}</button>
        </div>
      </div>
    </section>
  );
}

/** Footer link that reopens the banner. */
export function CookieSettingsLink({ className }: { className?: string }) {
  const t = useT();
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new CustomEvent(OPEN_CONSENT_EVENT))}>
      {t("footer.cookies.settings")}
    </button>
  );
}
