import type { TFn } from "@/i18n/core";
import type { TKey } from "@/i18n/types";
import { KIND_LABEL, tagLabel } from "@/lib/content/articles";

type T = TFn<TKey>;

/** "45 min" / "1 hr 5 min" in the visitor's language (null for no time). */
export function minutesText(t: T, min: number | null | undefined) {
  if (!min || min <= 0) return null;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return t("common.mins", { count: m });
  return m ? t("common.hrsMins", { h, m }) : t("common.hrs", { h });
}

/** A recipe tag ("south-indian") as a label; unknown tags fall back to the English-style label. */
export const recipeTag = (t: T, tag: string) => t.dyn(`recipes.tags.${tag}`, undefined, tagLabel(tag));

/** "Recipe" / "Article". */
export const kindLabel = (t: T, kind: string) => t.dyn(`recipes.kind.${kind}`, undefined, KIND_LABEL[kind] ?? kind);
