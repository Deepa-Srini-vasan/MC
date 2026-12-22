/**
 * "Expected by" date for an open courier order (QA-084): ship date (or order date + one day to pack) plus the
 * pincode's delivery days. Null once delivered or cancelled, for local deliveries (they have a slot), and when the
 * date has already passed (then the courier tracking is the better guide).
 */
export function expectedDelivery(
  o: { status: string; deliveryMode: string; createdAt: Date; shippedAt: Date | null },
  etaDays: number | null,
  now = new Date(),
  packDays = 1,
): Date | null {
  if (etaDays == null || o.deliveryMode === "LOCAL") return null;
  if (!["COD_CONFIRM", "CONFIRMED", "PACKED", "SHIPPED"].includes(o.status)) return null;
  const from = o.shippedAt ?? new Date(+o.createdAt + packDays * 86_400_000);
  const d = new Date(+from + etaDays * 86_400_000);
  return d < now ? null : d;
}
