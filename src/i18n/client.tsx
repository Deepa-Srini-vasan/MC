"use client";

import { createContext, useContext, useMemo } from "react";
import { DEFAULT_LOCALE, type Locale } from "./config";
import { makeT, type TFn, type Tree } from "./core";
import type { Messages, TKey } from "./types";

type Ctx = { locale: Locale; messages: Messages | null };
const I18nContext = createContext<Ctx>({ locale: DEFAULT_LOCALE, messages: null });

/** Mounted by the storefront layouts with the request's language and its (English-filled) dictionary. */
export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Messages; children: React.ReactNode }) {
  const value = useMemo(() => ({ locale, messages }), [locale, messages]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Translator for client components: `const t = useT(); t("cart.title")`. */
export function useT(): TFn<TKey> {
  const { locale, messages } = useContext(I18nContext);
  return useMemo(() => makeT<TKey>(locale, messages as unknown as Tree | null), [locale, messages]);
}

export function useLocale(): Locale {
  return useContext(I18nContext).locale;
}
