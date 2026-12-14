"use client";

import { useEffect, useState } from "react";
import { LOCALE_COOKIE, LOCALE_HINT_COOKIE, HTML_LANG, isShownLocale } from "@/i18n/config";
import { useLocale, useT } from "@/i18n/client";
import { switchLocale } from "./switchLocale";

const hasCookie = (name: string) => document.cookie.split(";").some((c) => c.trim().startsWith(`${name}=`));

/**
 * "தமிழில் பார்க்கவா? / हिंदी में देखें?" — a small, dismissible bar shown to visitors whose
 * browser prefers Tamil or Hindi and who haven't picked a language yet. We never redirect
 * by browser language (search engines would only ever see one version).
 */
export function LanguageSuggest() {
  const locale = useLocale();
  const t = useT();
  const [want, setWant] = useState<"ta" | "hi" | null>(null);
  useEffect(() => {
    if (locale !== "en" || hasCookie(LOCALE_COOKIE) || hasCookie(LOCALE_HINT_COOKIE)) return;
    const langs = (navigator.languages?.length ? navigator.languages : [navigator.language]).map((l) => l.toLowerCase());
    // The first of ta / hi / en the browser lists wins.
    const first = langs.find((l) => /^(ta|hi|en)\b/.test(l));
    // Only languages the store offers (SHOWN_LOCALES); a Hindi browser gets no bar while Hindi is hidden.
    if (first?.startsWith("ta")) setWant("ta");
    else if (first?.startsWith("hi") && isShownLocale("hi")) setWant("hi");
  }, [locale]);
  if (!want) return null;
  const dismiss = () => {
    document.cookie = `${LOCALE_HINT_COOKIE}=1; path=/; max-age=31536000; samesite=lax`;
    setWant(null);
  };
  return (
    <div role="region" aria-label={t("common.lang.label")} lang={HTML_LANG[want]} className="relative z-[60] bg-grain-100 text-ink">
      <div className="wrap flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-sm font-bold">
        <span>{want === "ta" ? t("common.lang.suggestTa") : t("common.lang.suggestHi")}</span>
        <button type="button" onClick={() => switchLocale(want)} className="rounded-full bg-leaf-700 px-3 py-1 text-white hover:bg-leaf-800">
          {want === "ta" ? "ஆம், தமிழ்" : "हाँ, हिंदी"}
        </button>
        <button type="button" onClick={dismiss} className="rounded-full px-2 py-1 text-ink-soft hover:bg-white" aria-label={t("common.lang.suggestDismiss")} lang={HTML_LANG[locale]}>
          ✕
        </button>
      </div>
    </div>
  );
}
