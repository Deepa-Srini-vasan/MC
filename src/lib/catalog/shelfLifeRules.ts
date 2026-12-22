/**
 * Minimum shelf life at dispatch (questionnaire 9.10): a batch must have at least `minDays` left before its expiry
 * date when the order ships. Pure (no database) so tests and pages can use it. 0 days = no minimum.
 * Used by allocateFefo (src/lib/orders/orders.ts) to pick long-enough batches first, and by changeOrderStatus /
 * shipOrder to refuse shipping an order that holds a short-dated batch.
 */
const DAY = 24 * 60 * 60 * 1000;

/** Whole days from `now` until `expiry` (negative once expired). */
export const daysLeft = (expiry: Date, now: Date) => Math.floor((+expiry - +now) / DAY);

/** True when the batch has fewer than minDays left (never true with no minimum). */
export const isShortDated = (expiry: Date, now: Date, minDays: number) => minDays > 0 && daysLeft(expiry, now) < minDays;

/** Batches that meet the minimum keep their order and come first; short-dated ones follow, still in order. */
export function preferFullShelfLife<T extends { expiryDate: Date }>(batches: T[], now: Date, minDays: number): T[] {
  if (!(minDays > 0)) return batches;
  return [...batches.filter((b) => !isShortDated(b.expiryDate, now, minDays)), ...batches.filter((b) => isShortDated(b.expiryDate, now, minDays))];
}

export type ShortBatch = { batchNo: string; sku: string; days: number };

/** The short-dated batches among an order's allocations, worst first. */
export function shortDatedBatches(allocs: { batchNo: string; sku: string; expiryDate: Date }[], now: Date, minDays: number): ShortBatch[] {
  return allocs
    .filter((a) => isShortDated(a.expiryDate, now, minDays))
    .map((a) => ({ batchNo: a.batchNo, sku: a.sku, days: daysLeft(a.expiryDate, now) }))
    .sort((a, b) => a.days - b.days);
}

/** Staff-facing reason an order can't ship yet. */
export function shortShelfLifeMessage(number: string, short: ShortBatch[], minDays: number): string {
  const list = short.map((s) => `${s.sku} batch ${s.batchNo} (${s.days < 0 ? "expired" : `${s.days} days left`})`).join(", ");
  return `Order ${number} can't ship: ${list} — below the ${minDays}-day minimum shelf life. Swap the packs for a fresher batch, or lower "Minimum shelf life at dispatch" in Settings.`;
}
