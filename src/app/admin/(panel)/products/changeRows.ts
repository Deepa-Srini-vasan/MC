import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import type { ChangeRow } from "./ChangeRequestCard";

/** Loads change requests with what each product / pack size looks like now (for "changed since asked"). */
export async function loadChangeRows(where: Prisma.ProductChangeWhereInput, take = 100): Promise<ChangeRow[]> {
  const rows = await db.productChange.findMany({ where, orderBy: { submittedAt: "desc" }, take, include: { product: true } });
  const vids = rows.map((r) => r.variantId).filter((x): x is string => !!x);
  const variants = vids.length ? await db.variant.findMany({ where: { id: { in: vids } } }) : [];
  const vmap = new Map(variants.map((v) => [v.id, v]));
  return rows.map((r) => {
    const v = r.variantId ? vmap.get(r.variantId) : null;
    return {
      ...r,
      product: { id: r.product.id, name: r.product.name, slug: r.product.slug, isActive: r.product.isActive, current: r.product },
      variant: v ? { label: v.label, sku: v.sku, current: v } : r.variantId ? { label: "Removed pack size", sku: "—", current: {} } : null,
    };
  });
}

export async function categoryNames() {
  const cats = await db.category.findMany({ select: { id: true, name: true } });
  return Object.fromEntries(cats.map((c) => [c.id, c.name]));
}
