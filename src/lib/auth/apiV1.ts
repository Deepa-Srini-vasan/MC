import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { siteUrl } from "@/lib/core/site";

/**
 * Response shapes for the developer API (/api/v1). Amounts are in paise (integers) with a rupee string
 * alongside, dates are ISO 8601 (UTC). Shapes only grow: fields are added, never renamed or removed in v1.
 */
const money = (paise: number) => ({ paise, inr: (paise / 100).toFixed(2) });

async function stockBySku(variantIds?: string[]) {
  const now = new Date();
  const rows = await db.batch.groupBy({
    by: ["variantId"],
    where: { qtyOnHand: { gt: 0 }, recalledAt: null, expiryDate: { gt: now }, ...(variantIds ? { variantId: { in: variantIds } } : {}) },
    _sum: { qtyOnHand: true },
  });
  return new Map(rows.map((r) => [r.variantId, r._sum.qtyOnHand ?? 0]));
}

/** Products on sale now with their pack sizes, prices and sellable stock. */
export async function apiProducts() {
  const products = await db.product.findMany({
    where: visibleProductWhere(),
    orderBy: { createdAt: "asc" },
    include: { category: { select: { slug: true, name: true } }, variants: { where: { isActive: true }, orderBy: { sortOrder: "asc" } } },
  });
  const stock = await stockBySku(products.flatMap((p) => p.variants.map((v) => v.id)));
  const base = siteUrl();
  return products.map((p) => ({
    id: p.id, slug: p.slug, name: p.name, url: `${base}/p/${p.slug}`, category: { slug: p.category.slug, name: p.category.name },
    short_description: p.shortDesc, hsn_code: p.hsnCode, gst_rate_pct: p.gstRatePct, veg: p.isVeg, millet: p.milletType, image_url: p.imageUrl,
    packs: p.variants.map((v) => ({
      id: v.id, sku: v.sku, label: v.label, net_grams: v.netGrams, shipping_grams: v.weightGrams,
      mrp: money(v.mrpPaise), price: money(v.pricePaise), stock: stock.get(v.id) ?? 0,
    })),
  }));
}

/** Sellable stock per SKU for every active pack (unexpired, unrecalled batches). */
export async function apiStock() {
  const variants = await db.variant.findMany({ where: { isActive: true }, select: { id: true, sku: true }, orderBy: { sku: "asc" } });
  const stock = await stockBySku();
  return variants.map((v) => ({ sku: v.sku, stock: stock.get(v.id) ?? 0 }));
}

export const orderInclude = {
  items: { orderBy: { id: "asc" as const } },
  user: { select: { name: true, phone: true, email: true } },
} satisfies Prisma.OrderInclude;
type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

/** One order as the API (and webhooks) send it. Includes the customer's contact details and address. */
export function orderPayload(o: OrderRow) {
  return {
    id: o.id, number: o.number, created_at: o.createdAt.toISOString(), status: o.status, channel: o.channel, source: o.source,
    payment: { method: o.paymentMethod, status: o.paymentStatus, paid: money(o.amountPaidPaise), wallet: money(o.walletPaise) },
    customer: { name: o.user.name, phone: o.user.phone, email: o.user.email },
    ship_to: { name: o.shipName, phone: o.shipPhone, line1: o.shipLine1, line2: o.shipLine2, city: o.shipCity, state: o.shipState, pincode: o.shipPincode },
    gstin: o.gstin,
    delivery: { mode: o.deliveryMode, courier: o.courier, awb: o.awb, slot_date: o.slotDate, shipped_at: o.shippedAt?.toISOString() ?? null, delivered_at: o.deliveredAt?.toISOString() ?? null },
    items: o.items.map((i) => ({ sku: i.sku, name: i.productName, pack: i.variantLabel, qty: i.qty, unit_price: money(i.unitPaise), mrp: money(i.mrpPaise), line_total: money(i.linePaise), hsn_code: i.hsnCode, gst_rate_pct: i.gstRatePct, free_gift: i.isFreeGift })),
    totals: { subtotal: money(o.subtotalPaise), discount: money(o.discountPaise), shipping: money(o.shippingPaise), cod_fee: money(o.codFeePaise), gift_wrap: money(o.giftWrapPaise), tax_included: money(o.taxPaise), total: money(o.totalPaise) },
    coupon: o.couponCode, notes: o.notes,
  };
}
