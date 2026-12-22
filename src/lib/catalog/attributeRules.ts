/**
 * Custom product attributes: pure rules shared by the admin forms, the store and tests (no database here,
 * so client components can import it). The database side is src/lib/catalog/attributes.ts.
 */

export const ATTRIBUTE_TYPES = ["TEXT", "NUMBER", "YES_NO", "CHOICE", "MULTI"] as const;
export type AttributeType = (typeof ATTRIBUTE_TYPES)[number];
export const isAttributeType = (v: unknown): v is AttributeType => typeof v === "string" && (ATTRIBUTE_TYPES as readonly string[]).includes(v);

export const ATTRIBUTE_TYPE_LABEL: Record<AttributeType, { label: string; hint: string }> = {
  TEXT: { label: "Text", hint: "Any short text, e.g. Origin: “Kolli Hills, Tamil Nadu”." },
  NUMBER: { label: "Number", hint: "A number with a unit, e.g. Cooking time: 5 minutes." },
  YES_NO: { label: "Yes / No", hint: "e.g. Ready to eat: Yes. Can be a store filter." },
  CHOICE: { label: "One choice", hint: "Pick one from your list, e.g. Spice level: Mild / Medium / Hot. Can be a store filter." },
  MULTI: { label: "Several choices", hint: "Pick any from your list, e.g. Good for: Breakfast, Kids' tiffin, Snacks. Can be a store filter." },
};

/** Types that can be store filters (a fixed set of values). */
export const FILTERABLE_TYPES: readonly AttributeType[] = ["YES_NO", "CHOICE", "MULTI"];

export const ATTRIBUTE_LIMITS = { nameMax: 40, unitMax: 20, textMax: 200, optionsMax: 30, optionMax: 40, maxAttributes: 40 } as const;

/** Storefront language. Attribute names and options have Tamil and Hindi text; other languages show English. */
export type Locale3 = "en" | "ta" | "hi" | "te" | "ml" | "kn";
export type AttrOption = { code: string; en: string; ta?: string; hi?: string };
export type AttrDef = {
  id: string; key: string; type: string; name: string; nameTa?: string | null; nameHi?: string | null;
  unit?: string | null; unitTa?: string | null; unitHi?: string | null; options: string;
  showOnProduct: boolean; filterable: boolean; categoryIds: string; sort: number;
};
export type AttrValue = { value: string; valueTa?: string | null; valueHi?: string | null };

/** URL-safe key or option code from a label: lower case, a–z 0–9 and hyphens. Non-Latin labels fall back to `fallback`. */
export function slugCode(label: string, fallback: string, max = 30): string {
  const s = label.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "");
  return s || fallback;
}

/** Makes `base` unique among `taken` by adding -2, -3… */
export function uniqueCode(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  if (!set.has(base)) return base;
  for (let i = 2; ; i++) if (!set.has(`${base}-${i}`)) return `${base}-${i}`;
}

export function parseOptions(json: string | null | undefined): AttrOption[] {
  try {
    const v = JSON.parse(json || "[]");
    return Array.isArray(v) ? v.filter((o): o is AttrOption => !!o && typeof o.code === "string" && typeof o.en === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Options from the admin form. Rows keep their code (so filter links and saved product values survive a
 * rename); new rows get one made from the English label. Blank rows are dropped, duplicates refused.
 */
export function buildOptions(rows: { code?: string; en: string; ta?: string; hi?: string }[]): { ok: true; options: AttrOption[] } | { ok: false; error: string } {
  const out: AttrOption[] = [];
  const seenLabel = new Set<string>();
  const kept = rows.map((r) => r.code?.trim()).filter((c): c is string => !!c);
  for (const [i, r] of rows.entries()) {
    const en = r.en.trim().slice(0, ATTRIBUTE_LIMITS.optionMax);
    if (!en) continue;
    if (seenLabel.has(en.toLowerCase())) return { ok: false, error: `“${en}” is in the list twice.` };
    seenLabel.add(en.toLowerCase());
    const code = r.code?.trim() || uniqueCode(slugCode(en, `option-${i + 1}`), [...kept, ...out.map((o) => o.code)]);
    const ta = r.ta?.trim().slice(0, ATTRIBUTE_LIMITS.optionMax);
    const hi = r.hi?.trim().slice(0, ATTRIBUTE_LIMITS.optionMax);
    out.push({ code, en, ...(ta ? { ta } : {}), ...(hi ? { hi } : {}) });
  }
  if (out.length > ATTRIBUTE_LIMITS.optionsMax) return { ok: false, error: `At most ${ATTRIBUTE_LIMITS.optionsMax} choices.` };
  return { ok: true, options: out };
}

/** Whether an attribute is used for products in this category (no categories chosen = all). */
export function appliesTo(a: Pick<AttrDef, "categoryIds">, categoryId: string, parentId?: string | null): boolean {
  const ids = a.categoryIds.split(",").map((s) => s.trim()).filter(Boolean);
  return !ids.length || ids.includes(categoryId) || (!!parentId && ids.includes(parentId));
}

/**
 * Checks what staff entered for one product. Returns the stored value, null to clear it, or an error.
 * `raw` is a string (TEXT, NUMBER, YES_NO, CHOICE) or a list of codes (MULTI).
 */
export function normaliseValue(a: Pick<AttrDef, "type" | "name" | "options">, raw: string | string[]): { ok: true; value: string | null } | { ok: false; error: string } {
  const one = (Array.isArray(raw) ? raw[0] ?? "" : raw).trim();
  switch (a.type) {
    case "TEXT":
      return { ok: true, value: one ? one.replace(/\s+/g, " ").slice(0, ATTRIBUTE_LIMITS.textMax) : null };
    case "NUMBER": {
      if (!one) return { ok: true, value: null };
      const n = Number(one.replace(/,/g, ""));
      if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return { ok: false, error: `${a.name}: enter a number (0 or more).` };
      return { ok: true, value: String(Math.round(n * 100) / 100) };
    }
    case "YES_NO":
      if (!one) return { ok: true, value: null };
      return one === "yes" || one === "no" ? { ok: true, value: one } : { ok: false, error: `${a.name}: choose Yes or No.` };
    case "CHOICE": {
      if (!one) return { ok: true, value: null };
      return parseOptions(a.options).some((o) => o.code === one) ? { ok: true, value: one } : { ok: false, error: `${a.name}: that choice no longer exists. Reload and try again.` };
    }
    case "MULTI": {
      const codes = new Set(parseOptions(a.options).map((o) => o.code));
      const picked = [...new Set((Array.isArray(raw) ? raw : raw.split(",")).map((c) => c.trim()).filter(Boolean))];
      if (picked.some((c) => !codes.has(c))) return { ok: false, error: `${a.name}: a choice no longer exists. Reload and try again.` };
      // Keep the list's order so the same set is always stored the same way.
      const ordered = parseOptions(a.options).map((o) => o.code).filter((c) => picked.includes(c));
      return { ok: true, value: ordered.length ? ordered.join(",") : null };
    }
    default:
      return { ok: false, error: `${a.name}: unknown type.` };
  }
}

const pick = (en: string, ta: string | null | undefined, hi: string | null | undefined, locale: Locale3) =>
  (locale === "ta" && ta?.trim()) || (locale === "hi" && hi?.trim()) || en;

export const attributeName = (a: Pick<AttrDef, "name" | "nameTa" | "nameHi">, locale: Locale3) => pick(a.name, a.nameTa, a.nameHi, locale);
export const optionLabel = (o: AttrOption, locale: Locale3) => pick(o.en, o.ta, o.hi, locale);

/** The value as shoppers read it, in their language. `yesNo` gives the translated words. */
export function displayValue(a: AttrDef, v: AttrValue, locale: Locale3, yesNo: { yes: string; no: string }, numberLocale = "en-IN"): string | null {
  switch (a.type) {
    case "TEXT": return pick(v.value, v.valueTa, v.valueHi, locale) || null;
    case "NUMBER": {
      const n = Number(v.value);
      if (!Number.isFinite(n)) return null;
      const unit = a.unit ? pick(a.unit, a.unitTa, a.unitHi, locale) : "";
      return `${n.toLocaleString(numberLocale)}${unit ? ` ${unit}` : ""}`;
    }
    case "YES_NO": return v.value === "yes" ? yesNo.yes : v.value === "no" ? yesNo.no : null;
    case "CHOICE":
    case "MULTI": {
      const opts = parseOptions(a.options);
      const labels = v.value.split(",").map((c) => opts.find((o) => o.code === c)).filter((o): o is AttrOption => !!o).map((o) => optionLabel(o, locale));
      return labels.length ? labels.join(", ") : null;
    }
    default: return null;
  }
}

/** Filter links use ?f_<key>=<code> (YES_NO filters on "yes" only). */
export const FILTER_PREFIX = "f_";
export const filterParam = (key: string) => `${FILTER_PREFIX}${key}`;
export const FILTER_VALUE_RE = /^[a-z0-9-]{1,40}$/;

/** Attribute filters from URL params: { key: code }, unsafe values dropped. */
export function attrFiltersFrom(params: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (!k.startsWith(FILTER_PREFIX) || !v) continue;
    const key = k.slice(FILTER_PREFIX.length);
    if (FILTER_VALUE_RE.test(key) && FILTER_VALUE_RE.test(v)) out[key] = v;
  }
  return out;
}
