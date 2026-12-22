import { mergeDict, type Tree } from "./core";
import type { Locale } from "./config";
import { en, type Messages } from "./en";
import { ta } from "./ta";
import { hi } from "./hi";
import { te } from "./te";
import { ml } from "./ml";
import { kn } from "./kn";

const RAW: Record<Locale, Tree> = {
  en: en as unknown as Tree, ta: ta as unknown as Tree, hi: hi as unknown as Tree,
  te: te as unknown as Tree, ml: ml as unknown as Tree, kn: kn as unknown as Tree,
};
const merged = new Map<Locale, Messages>();

/** The dictionary for a language with English filled in wherever a translation is missing. Server only. */
export function messagesFor(locale: Locale): Messages {
  let m = merged.get(locale);
  if (!m) merged.set(locale, (m = locale === "en" ? en : (mergeDict(en as unknown as Tree, RAW[locale]) as unknown as Messages)));
  return m;
}
