import { requireStaff } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { toCsv, inr } from "@/lib/core/csv";
import { COLUMNS, isImportKind, KIND_INFO, TIER_KEYS, templateRows } from "@/lib/core/csvImport";

/**
 * Import templates. /api/admin/import/template/PRODUCTS gives the headings plus example rows
 * (their SKUs start with EXAMPLE- and are refused on import, so they can't be imported by mistake).
 * ?fill=current gives the current catalogue in the same layout, ready to edit and re-import.
 */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const kind = (await params).kind.toUpperCase();
  if (!isImportKind(kind)) return new Response("Not found", { status: 404 });
  for (const area of KIND_INFO[kind].area) {
    const staff = await requireStaff(area);
    if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  }
  const fill = new URL(req.url).searchParams.get("fill") === "current" && (kind === "PRODUCTS" || kind === "PRICES");
  let header: string[];
  let rows: (string | number | null)[][];
  if (!fill) ({ header, rows } = templateRows(kind));
  else {
    const variants = await db.variant.findMany({
      orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }],
      include: { product: { include: { category: true } }, tierPrices: true },
    });
    if (kind === "PRODUCTS") {
      header = COLUMNS.PRODUCTS.map((c) => c.label);
      rows = variants.map((v) => {
        const p = v.product;
        const val: Record<string, string | number | null> = {
          sku: v.sku, name: p.name, slug: p.slug, category: p.category.name, shortDesc: p.shortDesc, description: p.description, ingredients: p.ingredients,
          allergens: p.allergens, hsnCode: p.hsnCode, gstRatePct: p.gstRatePct, shelfLifeDays: p.shelfLifeDays, milletType: p.milletType,
          tags: p.tags.split(",").filter(Boolean).join(", "), isVeg: p.isVeg ? "yes" : "no", isActive: p.isActive ? "yes" : "no",
          label: v.label, netGrams: v.netGrams, weightGrams: v.weightGrams, mrpPaise: inr(v.mrpPaise), pricePaise: inr(v.pricePaise),
          costPaise: v.costPaise == null ? null : inr(v.costPaise), lowStockAt: v.lowStockAt, casePack: v.casePack, b2bMinCases: v.b2bMinCases, variantActive: v.isActive ? "yes" : "no",
        };
        return COLUMNS.PRODUCTS.map((c) => val[c.key] ?? null);
      });
    } else {
      header = ["Product (not imported)", ...COLUMNS.PRICES.map((c) => c.label)];
      rows = variants.map((v) => [
        `${v.product.name} · ${v.label}`, v.sku, inr(v.mrpPaise), inr(v.pricePaise), v.costPaise == null ? null : inr(v.costPaise),
        ...TIER_KEYS.map((t) => {
          const tp = v.tierPrices.find((x) => x.tier === t);
          return tp ? inr(tp.pricePaise) : null;
        }),
      ]);
    }
  }
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const name = `nutri-foodzee_${kind.toLowerCase()}_${fill ? `current_${day}` : "template"}.csv`;
  return new Response(toCsv(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
