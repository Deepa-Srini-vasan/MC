import type { Locale } from "./config";

/**
 * Tiny translation engine shared by server and browser code.
 *   t("cart.title")                         → "Your basket"
 *   t("cart.items", { count: 3 })           → plural form chosen with Intl.PluralRules
 *   t("checkout.codFee", { fee: "₹40" })    → "{fee}" placeholders filled in
 * Missing or empty translations fall back to English (the merged dictionary already holds English).
 */

/** Plural forms (Intl.PluralRules categories). en/ta/hi only use one + other. */
export type Plural = { zero?: string; one?: string; two?: string; few?: string; many?: string; other: string };
export type Leaf = string | Plural;
export interface Tree { [k: string]: Leaf | Tree }

/** Same keys as the English dictionary; every leaf a string (or plural forms). */
export type DictShape<T> = { [K in keyof T]: T[K] extends string ? string : T[K] extends Plural ? Plural : DictShape<T[K]> };

/** Dot paths of every leaf: "cart.title" | "cart.items" | … */
export type Paths<T> = {
  [K in keyof T & string]: T[K] extends string ? K : T[K] extends Plural ? K : `${K}.${Paths<T[K]>}`;
}[keyof T & string];

export type TVars = Record<string, string | number>;

const isPlural = (v: unknown): v is Plural => !!v && typeof v === "object" && typeof (v as Plural).other === "string";

/** Deep-merges a translation over English: empty / missing values keep English. */
export function mergeDict<T extends Tree>(base: T, over: Tree | undefined): T {
  if (!over) return base;
  const out: Tree = {};
  for (const [k, v] of Object.entries(base)) {
    const o = over[k];
    if (typeof v === "string") out[k] = typeof o === "string" && o.trim() ? o : v;
    else if (isPlural(v)) out[k] = isPlural(o) && o.other.trim() ? { ...v, ...o } : v;
    else out[k] = mergeDict(v as Tree, (o && typeof o === "object" && !isPlural(o) ? o : undefined) as Tree | undefined);
  }
  return out as T;
}

function lookup(dict: Tree | null, key: string): Leaf | undefined {
  let cur: Leaf | Tree | undefined = dict ?? undefined;
  for (const part of key.split(".")) {
    if (!cur || typeof cur === "string") return undefined;
    cur = (cur as Tree)[part];
  }
  return typeof cur === "string" || isPlural(cur) ? cur : undefined;
}

const rulesCache = new Map<string, Intl.PluralRules>();
function plural(locale: Locale, p: Plural, n: number) {
  let r = rulesCache.get(locale);
  if (!r) rulesCache.set(locale, (r = new Intl.PluralRules(locale)));
  if (n === 0 && p.zero) return p.zero;
  return (p as Record<string, string | undefined>)[r.select(n)] ?? p.other;
}

export function interpolate(s: string, vars?: TVars) {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] === undefined ? m : String(vars[k])));
}

export type TFn<K extends string = string> = {
  (key: K, vars?: TVars): string;
  /** For keys built at run time (e.g. API error codes): returns `fallback` (or the key) when unknown. */
  dyn: (key: string, vars?: TVars, fallback?: string) => string;
  /** True when the key exists. */
  has: (key: string) => boolean;
  locale: Locale;
};

export function makeT<K extends string>(locale: Locale, dict: Tree | null): TFn<K> {
  const resolve = (key: string, vars?: TVars, fallback?: string) => {
    const v = lookup(dict, key);
    if (v === undefined) return fallback !== undefined ? interpolate(fallback, vars) : key;
    const s = typeof v === "string" ? v : plural(locale, v, Number(vars?.count ?? 0));
    return interpolate(s, vars);
  };
  const t = ((key: K, vars?: TVars) => resolve(key, vars)) as TFn<K>;
  t.dyn = (key, vars, fallback) => resolve(key, vars, fallback);
  t.has = (key) => lookup(dict, key) !== undefined;
  t.locale = locale;
  return t;
}
