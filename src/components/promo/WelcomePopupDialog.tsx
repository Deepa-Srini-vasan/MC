"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { CONSENT_EVENT, readConsent, track } from "@/lib/marketing/analytics";
import { Sparkle } from "@/components/story/Scenery";
import { useT } from "@/i18n/client";
import { splitLocale } from "@/i18n/config";

const KEY = "mc_welcome_popup";
/** Never interrupt buying, paying, signing in or the account area. */
const QUIET = /^\/(checkout|pay|account|login|order|unsubscribe|track)(\/|$)/;

type Props = { headline: string; text: string; code: string; image: string | null; delaySeconds: number; againAfterDays: number; consentNeeded: boolean };

function dismissedRecently(code: string, days: number) {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null") as { at?: number; code?: string } | null;
    // A new coupon counts as a new pop-up.
    return !!v && v.code === code && typeof v.at === "number" && Date.now() - v.at < days * 86_400_000;
  } catch {
    return false;
  }
}

function remember(code: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), code }));
  } catch {}
}

/**
 * The welcome pop-up itself: a modal <dialog> (focus stays inside, Esc and the backdrop close it).
 * Waits for the cookie banner to be answered first, then for the delay, and never opens over
 * another open dialog (e.g. the cart).
 */
export function WelcomePopupDialog({ headline, text, code, image, delaySeconds, againAfterDays, consentNeeded }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = splitLocale(usePathname() || "/").path;
  const t = useT();
  const [copied, setCopied] = useState(false);
  const shown = useRef(false);
  const quiet = QUIET.test(pathname);

  const close = useCallback(() => {
    remember(code);
    ref.current?.close();
  }, [code]);

  useEffect(() => {
    if (quiet || shown.current || dismissedRecently(code, againAfterDays)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      const d = ref.current;
      if (!d || d.open || shown.current) return;
      // Something else is modal right now (cart drawer, another dialog): try again shortly.
      if (document.querySelector('[aria-modal="true"]:not(#welcome-popup), dialog[open]:not(#welcome-popup)') || document.getElementById("cookie-h")) {
        timer = setTimeout(open, 3000);
        return;
      }
      shown.current = true;
      d.showModal();
      track("view_promotion", { promotion_id: code, promotion_name: headline, creative_slot: "welcome_popup" });
    };
    const start = () => {
      clearTimeout(timer);
      timer = setTimeout(open, delaySeconds * 1000);
    };
    // Wait until the cookie banner has been answered (it's open when there's no choice yet).
    const bannerOpen = consentNeeded && !readConsent();
    const onConsent = () => start();
    if (bannerOpen || document.getElementById("cookie-h")) window.addEventListener(CONSENT_EVENT, onConsent, { once: true });
    else start();
    return () => {
      clearTimeout(timer);
      window.removeEventListener(CONSENT_EVENT, onConsent);
    };
  }, [quiet, code, headline, againAfterDays, delaySeconds, consentNeeded]);

  // Leaving for a quiet page (e.g. checkout) closes it without counting as a dismissal.
  useEffect(() => {
    if (quiet && ref.current?.open) ref.current.close();
  }, [quiet]);

  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(code);
      ok = true;
    } catch {
      // Older browsers / insecure origins: select the code so it can be copied by hand.
      const el = document.getElementById("welcome-code");
      if (el) {
        const r = document.createRange();
        r.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(r);
        ok = document.execCommand?.("copy") ?? false;
      }
    }
    setCopied(ok);
    remember(code);
    track("select_promotion", { promotion_id: code, promotion_name: headline, creative_slot: "welcome_popup" });
  };

  return (
    <dialog
      id="welcome-popup"
      ref={ref}
      aria-labelledby="welcome-h"
      aria-describedby="welcome-d"
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      className="m-auto w-[min(92vw,28rem)] overflow-visible rounded-[32px] bg-transparent p-0 text-ink backdrop:bg-[#2a2148]/55 backdrop:backdrop-blur-[2px] open:motion-safe:animate-[welcome-in_.35s_ease-out]"
    >
      <style>{`@keyframes welcome-in { from { opacity: 0; transform: translateY(16px) scale(.97); } to { opacity: 1; transform: none; } }`}</style>
      <div className="storybook-card relative grid gap-4 overflow-hidden p-6 text-center sm:p-8">
        <button type="button" onClick={close} className="absolute right-3 top-3 z-10 grid h-10 w-10 place-items-center rounded-full bg-white/90 text-xl font-bold text-ink ring-1 ring-grain-300 hover:ring-grain-500" aria-label={t("common.close")}>
          <span aria-hidden>×</span>
        </button>
        {image ? (
          <div className="relative -mx-6 -mt-6 aspect-[16/9] sm:-mx-8 sm:-mt-8">
            <Image src={image} alt="" fill sizes="448px" className="object-cover" unoptimized />
          </div>
        ) : (
          <span className="mx-auto flex items-center gap-2 pt-2" aria-hidden>
            <Sparkle className="h-5 w-5" color="#eab12f" /><Sparkle className="h-7 w-7" color="#f2588f" /><Sparkle className="h-5 w-5" color="#eab12f" />
          </span>
        )}
        <h2 id="welcome-h" className="text-3xl leading-tight">{headline}</h2>
        {text && <p id="welcome-d" className="font-semibold text-ink-soft">{text}</p>}
        <div className="mx-auto grid w-full max-w-xs gap-2">
          <span className="text-xs font-bold uppercase tracking-[.2em] text-grain-700">{t("promo.welcome.yourCode")}</span>
          <div className="flex items-center justify-between gap-2 rounded-2xl border-2 border-dashed border-grain-500 bg-grain-50 py-2 pl-4 pr-2">
            <span id="welcome-code" className="font-display text-2xl font-bold tracking-wider">{code}</span>
            <button type="button" onClick={copy} className="btn-primary shrink-0 whitespace-nowrap px-4 py-2 text-sm" autoFocus>{copied ? t("common.copied") : t("promo.welcome.copy")}</button>
          </div>
          <p role="status" className="min-h-[1.25rem] text-xs font-semibold text-leaf-700">{copied ? t("promo.welcome.copiedHint") : ""}</p>
        </div>
        <Link
          href="/c/all"
          onClick={() => { remember(code); track("select_promotion", { promotion_id: code, promotion_name: headline, creative_slot: "welcome_popup" }); ref.current?.close(); }}
          className="btn-accent mx-auto px-7 py-3 text-base"
        >
          {t("promo.welcome.startShopping")}
        </Link>
        <button type="button" onClick={close} className="mx-auto text-sm font-bold text-ink-soft underline">{t("promo.welcome.noThanks")}</button>
      </div>
    </dialog>
  );
}
