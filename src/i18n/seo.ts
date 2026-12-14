import type { Metadata } from "next";
import { HTML_LANG, localizedPath, SHOWN_LOCALES, type Locale } from "./config";
import { getLocale } from "./server";

/**
 * Canonical + hreflang alternates for a public page, e.g. in generateMetadata:
 *   alternates: await localeAlternates(`/p/${slug}`)
 * The canonical is the URL of the language being shown (/ta/p/x for Tamil), so each language
 * version is indexed on its own; x-default points at English.
 */
export async function localeAlternates(path: string, locale?: Locale): Promise<NonNullable<Metadata["alternates"]>> {
  const l = locale ?? (await getLocale());
  return {
    canonical: localizedPath(path, l),
    languages: {
      ...Object.fromEntries(SHOWN_LOCALES.map((s) => [HTML_LANG[s], localizedPath(path, s)])),
      "x-default": localizedPath(path, "en"),
    },
  };
}

/** Open Graph locale ("ta_IN"). */
export const ogLocale = (l: Locale) => HTML_LANG[l].replace("-", "_");
