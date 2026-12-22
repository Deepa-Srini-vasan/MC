import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { limitRequest } from "@/lib/core/rateLimit";

/** Pack sizes on sale for up to 30 products, for the cart's size picker: { [productId]: [{ variantId, label, pricePaise, inStock }] }. */
export async function GET(req: Request) {
  const limited = limitRequest(req, "quickView");
  if (limited) return limited;
  const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").filter((s) => /^[a-z0-9]{10,40}$/.test(s)).slice(0, 30);
  if (!ids.length) return NextResponse.json({});
  const now = new Date();
  const variants = await db.variant.findMany({
    where: { productId: { in: ids }, isActive: true, product: visibleProductWhere(now) },
    orderBy: { sortOrder: "asc" },
    select: { id: true, productId: true, label: true, pricePaise: true, batches: { where: { expiryDate: { gt: now }, qtyOnHand: { gt: 0 }, recalledAt: null }, select: { qtyOnHand: true } } },
  });
  const out: Record<string, { variantId: string; label: string; pricePaise: number; inStock: boolean }[]> = {};
  for (const v of variants) (out[v.productId] ??= []).push({ variantId: v.id, label: v.label, pricePaise: v.pricePaise, inStock: v.batches.length > 0 });
  return NextResponse.json(out, { headers: { "Cache-Control": "private, max-age=60" } });
}
