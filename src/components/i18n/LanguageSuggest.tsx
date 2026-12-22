"use client";

import { useEffect, useState } from "react";
import { LOCALE_COOKIE, LOCALE_HINT_COOKIE, HTML_LANG, isShownLocale, type Locale } from "@/i18n/config";
import { useLocale, useT } from "@/i18n/client";
import { switchLocale } from "./switchLocale";

/** The offer, in the language offered (draft wording — have native speakers check). */
const OFFER: Record<Exclude<Locale, "en">, { ask: string; yes: string }> = {
  ta: { ask: "தமிழில் பார்க்கவா?", yes: "ஆம், தமிழ்" },
  hi: { ask: "हिंदी में देखें?", yes: "हाँ, हिंदी" },
  te: { ask: "తెలుగులో చూడాలా?", yes: "అవును, తెలుగు" },
  ml: { ask: "മലയാളത്തിൽ കാണണോ?", yes: "അതെ, മലയാളം" },
  kn: { ask: "ಕನ್ನಡದಲ್ಲಿ ನೋಡಬೇಕೆ?", yes: "ಹೌದು, ಕನ್ನಡ" },
};

const hasCookie = (name: string) => document.cookie.split(";").some((c) => c.trim().startsWith(`${name}=`));

/**
 * "தமிழில் பார்க்கவா? / हिंदी में देखें? / …" — a small, dismissible bar shown to visitors whose
 * browser prefers one of our Indian languages and who haven't picked a language yet. We never redirect
 * by browser language (search engines would only ever see one version).
 */
export function LanguageSuggest() {
  const locale = useLocale();
  const t = useT();
  const [want, setWant] = useState<Exclude<Locale, "en"> | null>(null);
  useEffect(() => {
    if (locale !== "en" || hasCookie(LOCALE_COOKIE) || hasCookie(LOCALE_HINT_COOKIE)) return;
    const langs = (navigator.languages?.length ? navigator.languages : [navigator.language]).map((l) => l.toLowerCase());
    // The first of our languages (or English) the browser lists wins; only languages the store offers.
    const first = langs.map((l) => l.split("-")[0]).find((l) => l === "en" || (l in OFFER && isShownLocale(l)));
    if (first && first !== "en") setWant(first as Exclude<Locale, "en">);
  }, [locale]);
  if (!want) return null;
  const dismiss = () => {
    document.cookie = `${LOCALE_HINT_COOKIE}=1; path=/; max-age=31536000; samesite=lax`;
    setWant(null);
  };
  return (
    <div role="region" aria-label={t("common.lang.label")} lang={HTML_LANG[want]} className="relative z-[60] bg-grain-100 text-ink">
      <div className="wrap flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-sm font-bold">
        <span>{OFFER[want].ask}</span>
        <button type="button" onClick={() => switchLocale(want)} className="rounded-full bg-leaf-700 px-3 py-1 text-white hover:bg-leaf-800">
          {OFFER[want].yes}
        </button>
        <button type="button" onClick={dismiss} className="rounded-full px-2 py-1 text-ink-soft hover:bg-white" aria-label={t("common.lang.suggestDismiss")} lang={HTML_LANG[locale]}>
          ✕
        </button>
      </div>
    </div>
  );
}
