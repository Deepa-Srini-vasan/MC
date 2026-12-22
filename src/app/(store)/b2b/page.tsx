import { db } from "@/lib/core/db";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { requireApprovedBusiness, creditPosition, tierUnitPrice, isTier, canOrder } from "@/lib/b2b/b2b";
import { getSettings } from "@/lib/core/settings";
import { QuickOrder, type SheetRow } from "./QuickOrder";
import { reorderCases } from "@/lib/b2b/b2bStatement";
import { slabsFrom } from "@/lib/b2b/b2bSlabs";
import { getT } from "@/i18n/server";
import { localizeProducts, localizeCategories } from "@/lib/core/translate";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("b2b.meta.order") };
}

export default async function B2BOrderPage({ searchParams }: { searchParams: Promise<{ reorder?: string }> }) {
  const b = await requireApprovedBusiness();
  const { reorder } = await searchParams;
  const settings = await getSettings();
  const now = new Date();
  const [variants, credit] = await Promise.all([
    db.variant.findMany({
      where: { isActive: true, product: visibleProductWhere(now) },
      orderBy: [{ product: { category: { sortOrder: "asc" } } }, { product: { name: "asc" } }, { sortOrder: "asc" }],
      include: { product: { include: { category: true } }, tierPrices: true, batches: { where: { expiryDate: { gt: now }, qtyOnHand: { gt: 0 } }, select: { qtyOnHand: true } } },
    }),
    creditPosition(b),
  ]);
  const [pNames, cNames] = await Promise.all([
    localizeProducts(variants.map((v) => ({ id: v.product.id, name: v.product.name }))),
    localizeCategories(variants.map((v) => ({ id: v.product.category.id, name: v.product.category.name }))),
  ]);
  const pName = new Map(pNames.map((p) => [p.id, p.name]));
  const cName = new Map(cNames.map((c) => [c.id, c.name]));
  const tier = isTier(b.tier) ? b.tier : "RETAILER";
  const rows: SheetRow[] = variants.map((v) => ({
    variantId: v.id, sku: v.sku, category: cName.get(v.product.category.id) ?? v.product.category.name, name: pName.get(v.product.id) ?? v.product.name, label: v.label,
    casePack: v.casePack, minCases: v.b2bMinCases, unitPaise: tierUnitPrice(v, tier, settings), retailPaise: v.pricePaise, mrpPaise: v.mrpPaise,
    stock: v.batches.reduce((s, x) => s + x.qtyOnHand, 0), gstRatePct: v.product.gstRatePct,
    specSheetUrl: v.product.specSheetUrl, labReportUrl: v.product.labReportUrl,
  }));
  return (
    <QuickOrder
      rows={rows}
      business={{ name: b.businessName, address: `${b.line1}${b.line2 ? `, ${b.line2}` : ""}, ${b.city}, ${b.state} ${b.pincode}`, gstin: b.gstin }}
      credit={{ limitPaise: b.creditLimitPaise, days: b.creditDays, ...credit }}
      minOrderPaise={settings.b2bMinOrderPaise}
      canOrder={canOrder(b)}
      slabs={slabsFrom(settings)}
      advancePct={settings.b2bAdvancePct}
      advanceDays={settings.b2bAdvanceBalanceDays}
      reorder={await reorderLines(b.id, reorder, rows)}
      sites={await db.businessSite.findMany({ where: { businessId: b.id }, orderBy: { label: "asc" }, select: { id: true, label: true, name: true, phone: true, line1: true, line2: true, city: true, pincode: true } })}
    />
  );
}

/** "Order again" from a past order: its packs as whole cases (only packs still on the price sheet). */
async function reorderLines(businessId: string, number: string | undefined, rows: SheetRow[]) {
  if (!number || !/^[A-Z0-9-]{1,30}$/.test(number)) return null;
  const o = await db.order.findFirst({ where: { number, businessId }, select: { number: true, items: { select: { variantId: true, qty: true, isFreeGift: true } } } });
  if (!o) return null;
  const byId = new Map(rows.map((r) => [r.variantId, r]));
  const cases: Record<string, number> = {};
  for (const i of o.items) {
    const r = i.variantId && !i.isFreeGift ? byId.get(i.variantId) : undefined;
    if (r) cases[r.variantId] = (cases[r.variantId] ?? 0) + reorderCases(i.qty, r.casePack, r.minCases);
  }
  return { number: o.number, cases, skipped: o.items.filter((i) => !i.isFreeGift && !(i.variantId && byId.has(i.variantId))).length };
}
