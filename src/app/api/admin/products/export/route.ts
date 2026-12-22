import { requireStaff } from "@/lib/auth/auth";
import { toCsv, inr } from "@/lib/core/csv";
import { findProducts, readFilters } from "@/app/admin/(panel)/products/query";

/** Catalogue as CSV, one row per pack size. Honours the same q / category / status filters as the Products page. */
export async function GET(req: Request) {
  const staff = await requireStaff("products");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const filters = readFilters(Object.fromEntries(new URL(req.url).searchParams));
  const products = await findProducts(filters);
  const header = ["Product", "Category", "SKU", "Pack size", "MRP (₹)", "Price (₹)", "Stock (units)", "Status", "HSN", "GST %"];
  const rows = products.flatMap((p) => {
    if (p.variants.length === 0) return [[p.name, p.category.name, "", "", null, null, 0, p.isActive ? "Live (no pack sizes)" : "Hidden", p.hsnCode, p.gstRatePct]];
    return p.variants.map((v) => [
      p.name, p.category.name, v.sku, v.label, inr(v.mrpPaise), inr(v.pricePaise), v.stock,
      !p.isActive ? "Hidden" : !v.isActive ? "Pack size off" : v.stock === 0 ? "Out of stock" : "Live",
      p.hsnCode, p.gstRatePct,
    ]);
  });
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return new Response(toCsv(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="nutri-foodzee_products_${day}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
