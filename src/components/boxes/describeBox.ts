import type { TFn } from "@/i18n/core";
import type { TKey } from "@/i18n/types";
import { rupees } from "@/lib/core/money";
import type { BundleRule } from "@/lib/catalog/bundleMath";

/** "Pick any 5 for ₹499" / "Any 6, 15% off" in the visitor's language (same wording as describeBox in lib/bundleMath). */
export function describeBoxText(t: TFn<TKey>, b: Pick<BundleRule, "pricing" | "value" | "boxSize">) {
  return b.pricing === "FIXED_PRICE"
    ? t("boxes.describe.pickFor", { count: b.boxSize, price: rupees(b.value) })
    : t("boxes.describe.anyPctOff", { count: b.boxSize, pct: b.value });
}
