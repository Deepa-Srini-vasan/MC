import { googleFeedXml } from "@/lib/catalog/productFeed";
import { googleFeed } from "@/lib/catalog/productFeedData";
import { getSettings } from "@/lib/core/settings";
import { BRAND, siteUrl } from "@/lib/core/site";

export const dynamic = "force-dynamic";

/** Google Merchant Center / Meta catalogue feed. Public (only what product pages show). Off: 404. */
export async function GET() {
  if ((await getSettings()).googleFeedOn <= 0) return new Response("Not found", { status: 404 });
  const { items } = await googleFeed();
  const xml = googleFeedXml(items, { siteUrl: siteUrl(), brand: BRAND, title: BRAND });
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=900, s-maxage=3600" },
  });
}
