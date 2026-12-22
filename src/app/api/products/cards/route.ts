import { NextResponse } from "next/server";
import { cardsByIds } from "@/lib/catalog/catalog";

export const dynamic = "force-dynamic";

/** Public card data for live products: GET /api/products/cards?ids=a,b,c (max 24, order kept). */
export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("ids") ?? "";
  const ids = [...new Set(raw.split(",").map((s) => s.trim()).filter((s) => /^[a-z0-9]{10,40}$/i.test(s)))].slice(0, 24);
  const cards = await cardsByIds(ids);
  return NextResponse.json({ cards }, { headers: { "Cache-Control": "no-store" } });
}
