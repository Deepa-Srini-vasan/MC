/**
 * Nutrition panel values (QA-138). A value counts only when it has a number in it ("12.4 g"); the seed's
 * "— g" placeholders and empty values are never shown to customers, who see "as on the pack label" instead.
 */
export type Nutrient = { label: string; value: string };

export const hasRealValue = (v: string) => /\d/.test(v);

/** The rows to show customers: labelled rows with a real number. Bad JSON gives []. */
export function shownNutrition(raw: string | null | undefined): Nutrient[] {
  try {
    const parsed = JSON.parse(raw || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((n) => n && typeof n.label === "string" && n.label.trim())
      .map((n) => ({ label: String(n.label).trim(), value: String(n.value ?? "").trim() }))
      .filter((n) => hasRealValue(n.value));
  } catch {
    return [];
  }
}

/** No real values at all: the product page says to check the pack, and staff get an alert. */
export const nutritionMissing = (raw: string | null | undefined) => shownNutrition(raw).length === 0;
