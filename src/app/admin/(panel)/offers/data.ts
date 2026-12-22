import type { Offer } from "@prisma/client";
import { db } from "@/lib/core/db";
import { parseOffersApplied } from "@/lib/marketing/offers";
import { SALE_STATUSES } from "@/lib/finance/reports";

export const TZ = "Asia/Kolkata";
/** YYYY-MM-DD in India time, for date inputs. */
export const ymd = (d: Date | null) => (d ? d.toLocaleDateString("en-CA", { timeZone: TZ }) : "");
export const nice = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });

export function offerStatus(o: Pick<Offer, "isActive" | "usageLimit" | "usedCount" | "startsAt" | "endsAt">, now: Date) {
  if (!o.isActive) return { label: "Off", cls: "bg-line text-ink-soft" };
  if (o.usageLimit != null && o.usedCount >= o.usageLimit) return { label: "Used up", cls: "bg-grain-100 text-ink" };
  if (o.endsAt && o.endsAt < now) return { label: "Expired", cls: "bg-red-50 text-red-800" };
  if (o.startsAt && o.startsAt > now) return { label: "Scheduled", cls: "bg-sky-100 text-ink" };
  return { label: "Active", cls: "bg-leaf-100 text-leaf-800" };
}

export type OfferStats = { orders: number; discountPaise: number; revenuePaise: number; gifts: number };

/** Usage per offer from Order.offersApplied (sold orders only: not cancelled or unpaid). */
export async function offerStats(): Promise<Map<string, OfferStats>> {
  const orders = await db.order.findMany({
    where: { offersApplied: { not: null }, status: { in: SALE_STATUSES } },
    select: { offersApplied: true, totalPaise: true },
  });
  const out = new Map<string, OfferStats>();
  for (const o of orders) {
    for (const a of parseOffersApplied(o.offersApplied)) {
      const s = out.get(a.id) ?? { orders: 0, discountPaise: 0, revenuePaise: 0, gifts: 0 };
      s.orders++;
      s.discountPaise += a.discountPaise;
      s.revenuePaise += o.totalPaise;
      if (a.giftVariantId) s.gifts++;
      out.set(a.id, s);
    }
  }
  return out;
}

/** Choices for the form: categories, products and pack sizes. */
export async function offerFormOptions() {
  const [categories, products] = await Promise.all([
    db.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.product.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, isActive: true, variants: { orderBy: { sortOrder: "asc" }, select: { id: true, label: true, sku: true, pricePaise: true, isActive: true } } },
    }),
  ]);
  return {
    categories,
    products: products.map((p) => ({ id: p.id, name: p.name, isActive: p.isActive })),
    variants: products.flatMap((p) => p.variants.map((v) => ({ id: v.id, name: `${p.name} · ${v.label}`, sku: v.sku, pricePaise: v.pricePaise, isActive: v.isActive && p.isActive }))),
  };
}
export type OfferFormOptions = Awaited<ReturnType<typeof offerFormOptions>>;

/** Names for the targets of an offer (for the list). */
export function targetNames(o: Pick<Offer, "appliesTo" | "targetIds">, opts: OfferFormOptions) {
  if (o.appliesTo === "ALL") return "everything";
  const ids = o.targetIds.split(",").filter(Boolean);
  const list = o.appliesTo === "CATEGORY" ? opts.categories : o.appliesTo === "PRODUCT" ? opts.products : opts.variants;
  const names = ids.map((id) => list.find((x) => x.id === id)?.name ?? "(deleted)");
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3} more` : names.join(", ");
}
