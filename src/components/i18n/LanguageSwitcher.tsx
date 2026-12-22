"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { SHOWN_LOCALES, LOCALE_NAME, LOCALE_SHORT, HTML_LANG, type Locale } from "@/i18n/config";
import { useLocale, useT } from "@/i18n/client";
import { localeHref, switchLocale } from "./switchLocale";
import { UI_ICONS } from "@/lib/catalog/categoryIcons";

/**
 * Language switcher. "compact" (header): a small drop-down showing the current language, opening the full
 * list. "list" (menu / footer): every language as a pill. Each choice is a real link to the page in that
 * language, so it also works before JavaScript loads.
 */
export function LanguageSwitcher({ variant = "compact", className = "" }: { variant?: "compact" | "list"; className?: string }) {
  const current = useLocale();
  const t = useT();
  const pathname = usePathname() || "/";
  const box = useRef<HTMLDetailsElement>(null);
  // The icon file is supplied by the client: show it only once it has really loaded (it may not exist yet).
  const icon = useRef<HTMLImageElement>(null);
  const [iconOk, setIconOk] = useState(false);
  useEffect(() => {
    const img = icon.current;
    if (img?.complete && img.naturalWidth > 0) setIconOk(true);
  }, []);
  const go = (e: React.MouseEvent, l: Locale) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    box.current?.removeAttribute("open");
    if (l !== current) switchLocale(l);
  };
  // Drop-down: close on a click outside or Escape.
  useEffect(() => {
    if (variant !== "compact") return;
    const close = (e: Event) => {
      const d = box.current;
      if (!d?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !d.contains(e.target as Node)) {
        d.removeAttribute("open");
        if (e instanceof KeyboardEvent) d.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", close); };
  }, [variant]);

  const link = (l: Locale, cls: string, label: React.ReactNode) => (
    <a
      href={localeHref(pathname, l)}
      hrefLang={HTML_LANG[l]}
      lang={HTML_LANG[l]}
      onClick={(e) => go(e, l)}
      aria-current={l === current ? "true" : undefined}
      title={l === current ? undefined : t("common.lang.switchTo", { name: LOCALE_NAME[l] })}
      className={cls}
    >
      {label}
    </a>
  );

  if (variant === "compact") {
    return (
      <nav aria-label={t("common.lang.choose")} className={className}>
        <details ref={box} className="relative">
          <summary className="flex h-8 cursor-pointer list-none items-center gap-1 rounded-full bg-white px-2.5 text-xs font-bold text-ink ring-1 ring-line hover:bg-leaf-50 [&::-webkit-details-marker]:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element -- icon file from the client; hidden until it exists */}
            <img ref={icon} src={UI_ICONS.language} alt="" width={26} height={26} className={`h-[26px] w-[26px] object-contain ${iconOk ? "" : "hidden"}`} onLoad={() => setIconOk(true)} />
            <span aria-hidden lang={HTML_LANG[current]}>{LOCALE_SHORT[current]}</span>
            <span className="sr-only">{LOCALE_NAME[current]}</span>
            <span aria-hidden className="text-[10px] text-ink-soft">▾</span>
          </summary>
          <ul className="absolute right-0 top-full z-50 mt-1.5 grid min-w-40 gap-0.5 rounded-xl bg-white p-1.5 text-sm font-semibold text-ink shadow-xl ring-1 ring-line">
            {SHOWN_LOCALES.map((l) => (
              <li key={l}>
                {link(l, `flex items-center justify-between gap-3 rounded-lg px-3 py-2 ${l === current ? "bg-leaf-700 text-white" : "hover:bg-leaf-50"}`, <>
                  {LOCALE_NAME[l]}
                  {l === current && <span aria-hidden>✓</span>}
                </>)}
              </li>
            ))}
          </ul>
        </details>
      </nav>
    );
  }
  return (
    <nav aria-label={t("common.lang.choose")} className={className}>
      <ul className="flex flex-wrap gap-2 text-sm font-medium">
        {SHOWN_LOCALES.map((l) => (
          <li key={l}>
            {link(l, `inline-block rounded-[3px] px-3 py-1.5 ring-1 transition ${l === current ? "bg-leaf-700 text-white ring-leaf-700" : "ring-line hover:bg-leaf-50"}`, LOCALE_NAME[l])}
          </li>
        ))}
      </ul>
    </nav>
  );
}
