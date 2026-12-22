import type { Bundle } from "@prisma/client";
import { db } from "@/lib/core/db";
import { eligiblePacks, priceBox } from "@/lib/catalog/bundles";

export const TZ = "Asia/Kolkata";
/** YYYY-MM-DD in India time, for date inputs. */
export const ymd = (d: Date | null) => (d ? d.toLocaleDateString("en-CA", { timeZone: TZ }) : "");
export const nice = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });

export function bundleStatus(b: Pick<Bundle, "isActive" | "startsAt" | "endsAt">, now: Date) {
  if (!b.isActive) return { label: "Off", cls: "bg-line text-ink-soft" };
  if (b.endsAt && b.endsAt <= now) return { label: "Ended", cls: "bg-red-50 text-red-800" };
  if (b.startsAt && b.startsAt > now) return { label: "Scheduled", cls: "bg-sky-100 text-ink" };
  return { label: "Live", cls: "bg-leaf-100 text-leaf-800" };
}

/** Choices for the form. */
export async function bundleFormOptions() {
  const [categories, products] = await Promise.all([
    db.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.product.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true, categoryId: true } }),
  ]);
  return { categories, products };
}
export type BundleFormOptions = Awaited<ReturnType<typeof bundleFormOptions>>;

/**
 * What customers can pick right now and what a box would cost: in-stock eligible packs, and the
 * cheapest and dearest box (respecting "max of each pack") with the saving on each.
 */
export async function bundlePreview(b: Pick<Bundle, "categoryIds" | "productIds" | "pricing" | "value" | "boxSize" | "maxPerItem">) {
  const packs = await eligiblePacks(b);
  const cap = (stock: number) => Math.min(stock, b.maxPerItem > 0 ? b.maxPerItem : b.boxSize);
  const fill = (sorted: typeof packs) => {
    let need = b.boxSize, sum = 0;
    for (const p of sorted) {
      const take = Math.min(need, cap(p.stock));
      sum += take * p.pricePaise;
      need -= take;
      if (!need) break;
    }
    return need ? null : sum;
  };
  const low = fill([...packs].sort((x, y) => x.pricePaise - y.pricePaise));
  const high = fill([...packs].sort((x, y) => y.pricePaise - x.pricePaise));
  return {
    packs: packs.length,
    products: new Set(packs.map((p) => p.productId)).size,
    fillable: low != null,
    cheapest: low == null ? null : { sum: low, saving: priceBox(b, low) },
    dearest: high == null ? null : { sum: high, saving: priceBox(b, high) },
  };
}
