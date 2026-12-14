import { cache } from "react";
import { cookies, headers } from "next/headers";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, LOCALE_HEADER, type Locale } from "./config";
import { makeT, type TFn, type Tree } from "./core";
import { messagesFor } from "./dictionaries";
import type { TKey } from "./types";

/**
 * The language of this request (server components, server actions, route handlers).
 * Middleware sets x-mc-locale for every request (prefix → cookie → English; admin/invoice always English).
 * Outside a request (scripts, cron) it is English.
 */
export const getLocale = cache(async (): Promise<Locale> => {
  try {
    const h = (await headers()).get(LOCALE_HEADER);
    if (isLocale(h)) return h;
    const c = (await cookies()).get(LOCALE_COOKIE)?.value;
    return isLocale(c) ? c : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
});

/** Translator for server components: `const t = await getT(); t("cart.title")`. */
export const getT = cache(async (locale?: Locale): Promise<TFn<TKey>> => {
  const l = locale ?? (await getLocale());
  return makeT<TKey>(l, messagesFor(l) as unknown as Tree);
});

/** Translator for a fixed language (e.g. messages to a customer in their saved language). */
export function tFor(locale: Locale): TFn<TKey> {
  return makeT<TKey>(locale, messagesFor(locale) as unknown as Tree);
}
