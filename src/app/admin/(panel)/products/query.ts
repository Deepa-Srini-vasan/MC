import type { Prisma } from "@prisma/client";
import { db, ci } from "@/lib/core/db";
import { visibleProductWhere } from "@/lib/catalog/catalog";

export type ProductFilters = { q?: string; category?: string; status?: string };
export const STATUSES = [
  { value: "live", label: "Live now" },
  { value: "scheduled", label: "Scheduled (not live yet)" },
  { value: "ended", label: "Schedule ended" },
  { value: "hidden", label: "Hidden" },
  { value: "out", label: "Out of stock" },
] as const;

export function readFilters(sp: Record<string, string | string[] | undefined>): ProductFilters {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const status = one("status");
  return { q: one("q")?.slice(0, 80), category: one("category"), status: STATUSES.some((s) => s.value === status) ? status : undefined };
}

/** Products for the admin list and CSV export, with unexpired stock per pack size. */
export async function findProducts(f: ProductFilters) {
  const now = new Date();
  const where: Prisma.ProductWhereInput = {};
  if (f.category) where.categoryId = f.category;
  if (f.status === "live") Object.assign(where, visibleProductWhere(now));
  if (f.status === "scheduled") Object.assign(where, { isActive: true, publishAt: { gt: now } });
  if (f.status === "ended") Object.assign(where, { isActive: true, unpublishAt: { lte: now } });
  if (f.status === "hidden") where.isActive = false;
  if (f.q) where.OR = [{ name: ci(f.q) }, { slug: { contains: f.q.toLowerCase() } }, { variants: { some: { sku: { contains: f.q.toUpperCase() } } } }];
  const products = await db.product.findMany({
    where,
    orderBy: [{ category: { sortOrder: "asc" } }, { name: "asc" }],
    include: {
      category: true,
      variants: { orderBy: { sortOrder: "asc" }, include: { batches: { where: { expiryDate: { gt: now } }, select: { qtyOnHand: true } } } },
    },
  });
  const rows = products.map((p) => {
    const variants = p.variants.map((v) => ({ ...v, stock: v.batches.reduce((a, b) => a + b.qtyOnHand, 0) }));
    // A product is out of stock when none of its sellable pack sizes has stock.
    const stock = variants.filter((v) => v.isActive).reduce((s, v) => s + v.stock, 0);
    return { ...p, variants, stock };
  });
  return f.status === "out" ? rows.filter((p) => p.stock === 0) : rows;
}
