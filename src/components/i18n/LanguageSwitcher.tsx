"use client";

import { usePathname } from "next/navigation";
import { SHOWN_LOCALES, LOCALE_NAME, LOCALE_SHORT, HTML_LANG, type Locale } from "@/i18n/config";
import { useLocale, useT } from "@/i18n/client";
import { localeHref, switchLocale } from "./switchLocale";

/**
 * Language switcher: "EN · த · हि" pills (compact) or full names (list, for menus/footer).
 * Each is a real link to the page in that language, so it also works before JavaScript loads.
 */
export function LanguageSwitcher({ variant = "compact", className = "" }: { variant?: "compact" | "list"; className?: string }) {
  const current = useLocale();
  const t = useT();
  const pathname = usePathname() || "/";
  const go = (e: React.MouseEvent, l: Locale) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (l !== current) switchLocale(l);
  };
  return (
    <nav aria-label={t("common.lang.choose")} className={className}>
      <ul className={variant === "compact" ? "flex items-center gap-0.5 rounded-[3px] bg-white p-0.5 text-xs font-semibold text-ink ring-1 ring-line" : "flex flex-wrap gap-2 text-sm font-medium"}>
        {SHOWN_LOCALES.map((l) => {
          const on = l === current;
          return (
            <li key={l}>
              <a
                href={localeHref(pathname, l)}
                hrefLang={HTML_LANG[l]}
                lang={HTML_LANG[l]}
                onClick={(e) => go(e, l)}
                aria-current={on ? "true" : undefined}
                title={on ? undefined : t("common.lang.switchTo", { name: LOCALE_NAME[l] })}
                className={
                  variant === "compact"
                    ? `grid h-7 min-w-7 place-items-center rounded-[2px] px-1.5 transition ${on ? "bg-leaf-700 text-white" : "hover:bg-leaf-50"}`
                    : `inline-block rounded-[3px] px-3 py-1.5 ring-1 transition ${on ? "bg-leaf-700 text-white ring-leaf-700" : "ring-line hover:bg-leaf-50"}`
                }
              >
                {variant === "compact" ? <><span aria-hidden>{LOCALE_SHORT[l]}</span><span className="sr-only">{LOCALE_NAME[l]}</span></> : LOCALE_NAME[l]}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
