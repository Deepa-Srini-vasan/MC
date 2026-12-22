import { NextResponse } from "next/server";
import { listProducts, suggestSearch } from "@/lib/catalog/catalog";
import { limitRequest } from "@/lib/core/rateLimit";

/**
 * Search-as-you-type for the header search box: up to 6 live products for what the visitor typed (same matching
 * as the search page, millet synonyms and Tamil / Hindi names included), and a "did you mean" when none match.
 */
export async function GET(req: Request) {
  const limited = limitRequest(req, "searchSuggest");
  if (limited) return limited;
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return NextResponse.json({ items: [] });
  const products = await listProducts({ q });
  const items = products.slice(0, 6).map((p) => {
    const v = p.variants.find((x) => x.isActive) ?? p.variants[0];
    return { slug: p.slug, name: p.name, imageUrl: p.imageUrl, imageColor: p.imageColor, pricePaise: v?.pricePaise ?? null, label: v?.label ?? null };
  });
  const didYouMean = items.length ? null : await suggestSearch(q);
  return NextResponse.json({ items, didYouMean }, { headers: { "Cache-Control": "private, max-age=30" } });
}
