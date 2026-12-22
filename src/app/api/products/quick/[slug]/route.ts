import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { visibleProductWhere, stockOf, ratingOf } from "@/lib/catalog/catalog";
import { socialProof, proofFor } from "@/lib/catalog/socialProof";
import { limitRequest } from "@/lib/core/rateLimit";
import { localizeProduct } from "@/lib/core/translate";

/** Small, browser-safe product data for the "Quick view" dialog. Visible products only; no costs or batch details. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const limited = limitRequest(req, "quickView");
  if (limited) return limited;
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,120}$/.test(slug)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const p = await db.product.findFirst({
    where: { slug, ...visibleProductWhere() },
    include: {
      variants: {
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        include: { batches: { where: { qtyOnHand: { gt: 0 }, recalledAt: null }, select: { qtyOnHand: true, expiryDate: true } } },
      },
      reviews: { where: { approved: true }, select: { rating: true } },
    },
  });
  if (!p || !p.variants.length) return NextResponse.json({ error: "Not found" }, { status: 404 });
  // Name and short description in the visitor's language (cookie / x-mc-locale), English fallback.
  const tr = await localizeProduct({ id: p.id, name: p.name, shortDesc: p.shortDesc });
  const sp = await socialProof();
  const variants = p.variants.map((v) => {
    const stock = stockOf(v);
    return { id: v.id, label: v.label, pricePaise: v.pricePaise, mrpPaise: v.mrpPaise, netGrams: v.netGrams, inStock: stock > 0, left: proofFor(sp, p.id, stock)?.left ?? null };
  });
  return NextResponse.json(
    {
      id: p.id, slug: p.slug, name: tr.name, shortDesc: tr.shortDesc, imageUrl: p.imageUrl, imageColor: p.imageColor, milletType: p.milletType, isVeg: p.isVeg,
      rating: ratingOf(p), bought30: proofFor(sp, p.id, 0)?.bought30 ?? null, variants,
    },
    { headers: { "Cache-Control": "private, max-age=60", Vary: "Cookie" } },
  );
}
