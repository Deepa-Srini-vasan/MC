import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { currentBusiness } from "@/lib/b2b/b2b";
import { limitRequest } from "@/lib/core/rateLimit";
import { recommendFor } from "@/lib/catalog/recommendations";

export const dynamic = "force-dynamic";

const ID_RE = /^[a-z0-9]{10,40}$/i;

/**
 * Cart / checkout suggestions: GET /api/recommendations?v=<variant ids, comma separated> (max 30).
 * Takes pack ids only (no personal data) and returns up to 3 cards for products not already in the
 * cart, at normal retail prices (checkout re-prices on the server anyway). Empty for approved
 * business buyers and when switched off in Settings.
 */
export async function GET(req: Request) {
  const limited = limitRequest(req, "recommendations");
  if (limited) return limited;
  const raw = new URL(req.url).searchParams.get("v") ?? "";
  const variantIds = [...new Set(raw.split(",").map((s) => s.trim()).filter((s) => ID_RE.test(s)))].slice(0, 30);
  const empty = NextResponse.json({ cards: [] }, { headers: { "Cache-Control": "private, no-store" } });
  if (!variantIds.length) return empty;
  const settings = await getSettings();
  if (settings.recommendationsOn <= 0) return empty;
  const business = await currentBusiness();
  if (business?.status === "APPROVED") return empty;
  const rows = await db.variant.findMany({ where: { id: { in: variantIds } }, select: { productId: true } });
  const productIds = [...new Set(rows.map((r) => r.productId))];
  // Suggestions are optional: never break the cart over them.
  const recs = await recommendFor(productIds, { limit: 3 }).catch((e) => {
    console.error("[recommendations]", e);
    return [];
  });
  const cards = recs.map((c) => ({ id: c.id, slug: c.slug, name: c.name, imageColor: c.imageColor, imageUrl: c.imageUrl, variant: c.variant }));
  return NextResponse.json({ cards }, { headers: { "Cache-Control": "private, no-store" } });
}
