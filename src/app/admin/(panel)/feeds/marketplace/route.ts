import { requireStaff } from "@/lib/auth/auth";
import { loadFeedProducts } from "@/lib/catalog/productFeedData";
import { getSettings } from "@/lib/core/settings";
import { marketplaceRows, amazonPriceQuantity, flipkartStockPrice } from "@/lib/catalog/marketplaceExport";
import { logActivity } from "@/lib/core/audit";

export const dynamic = "force-dynamic";

/** Stock and price file for Amazon (?channel=amazon) or Flipkart (?channel=flipkart). */
export async function GET(req: Request) {
  const staff = await requireStaff("products");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const channel = new URL(req.url).searchParams.get("channel") === "flipkart" ? "flipkart" : "amazon";
  const s = await getSettings();
  const opts = { bufferUnits: s.marketplaceStockBuffer, markupPct: s.marketplaceMarkupPct, handlingDays: s.marketplaceHandlingDays };
  const rows = marketplaceRows(await loadFeedProducts(), opts);
  await logActivity(staff.phone, "products", `downloaded ${channel === "amazon" ? "Amazon" : "Flipkart"} stock & price file`, { detail: `${rows.length} packs` });
  const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const amazon = channel === "amazon";
  return new Response(amazon ? amazonPriceQuantity(rows, opts) : flipkartStockPrice(rows), {
    headers: {
      "Content-Type": amazon ? "text/plain; charset=utf-8" : "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${channel}_stock_price_${day}.${amazon ? "txt" : "csv"}"`,
      "Cache-Control": "no-store",
    },
  });
}
