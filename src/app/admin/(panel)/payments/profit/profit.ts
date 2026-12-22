import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { orderTaxLines } from "@/lib/finance/tax";
import { inclusiveTax } from "@/lib/catalog/pricing";
import { SALE_STATUSES } from "@/lib/finance/reports";
import { ONLINE_GATEWAYS, periodBounds, type Period } from "@/lib/payments/reconcile";

/**
 * Profit report. Figures are ex-GST (GST collected isn't income). Revenue is at selling price
 * before discounts; discounts, gateway fees, refunds and the courier estimate come off after.
 * Cost of goods uses each allocated batch's cost, falling back to the pack's default cost.
 */

export const AVG_COURIER_KEY = "avgCourierCostPaise";
export const LOW_MARGIN_PCT = 20;

export async function avgCourierCost(): Promise<number | null> {
  const row = await db.setting.findUnique({ where: { key: AVG_COURIER_KEY } });
  const n = row ? Number(row.value) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

export type ProductProfit = {
  productId: string;
  name: string;
  units: number;
  revenue: number;
  /** Revenue of the units whose cost is known (margin is calculated on these). */
  revenueCosted: number;
  cogs: number;
  missingUnits: number;
  missingSkus: Set<string>;
  profit: number;
  marginPct: number | null;
};

export async function profitReport(r: Period) {
  const [settings, courier, orders] = await Promise.all([
    getSettings(),
    avgCourierCost(),
    db.order.findMany({
      where: { status: { in: SALE_STATUSES }, createdAt: periodBounds(r) },
      include: {
        items: { include: { variant: { select: { productId: true, costPaise: true } }, allocations: { include: { batch: { select: { batchNo: true, costPaise: true } } } } } },
        gatewayPayments: { where: { gateway: { in: ONLINE_GATEWAYS } }, select: { feePaise: true, taxPaise: true } },
      },
    }),
  ]);

  const products = new Map<string, ProductProfit>();
  let revenue = 0, cogs = 0, discounts = 0, shippingIncome = 0, refunds = 0, gatewayFees = 0, gatewayFeeGst = 0, missingLines = 0;

  for (const o of orders) {
    const t = orderTaxLines(o, settings.shippingGstPct);
    const byId = new Map(t.lines.map((l) => [l.key, l]));
    for (const i of o.items) {
      const listTaxable = i.linePaise - inclusiveTax(i.linePaise, i.gstRatePct);
      const after = byId.get(i.id)?.taxable ?? listTaxable;
      discounts += listTaxable - after;
      revenue += listTaxable;

      // Cost: allocated batches first, any unallocated units at the pack's default cost.
      let lineCost = 0, costedUnits = 0, allocated = 0;
      for (const a of i.allocations) {
        allocated += a.qty;
        const unit = a.batch.costPaise ?? i.variant.costPaise;
        if (unit != null) { lineCost += unit * a.qty; costedUnits += a.qty; }
      }
      const rest = Math.max(0, i.qty - allocated);
      if (rest && i.variant.costPaise != null) { lineCost += i.variant.costPaise * rest; costedUnits += rest; }
      const missing = i.qty - costedUnits;
      if (missing > 0) missingLines++;
      cogs += lineCost;

      const p = products.get(i.variant.productId) ?? {
        productId: i.variant.productId, name: i.productName, units: 0, revenue: 0, revenueCosted: 0, cogs: 0, missingUnits: 0, missingSkus: new Set<string>(), profit: 0, marginPct: null,
      };
      p.units += i.qty;
      p.revenue += listTaxable;
      p.revenueCosted += i.qty ? Math.round((listTaxable * costedUnits) / i.qty) : 0;
      p.cogs += lineCost;
      p.missingUnits += missing;
      if (missing > 0) p.missingSkus.add(i.sku);
      products.set(p.productId, p);
    }
    shippingIncome += t.lines.find((l) => l.key === "shipping")?.taxable ?? 0;
    if (o.refundedPaise > 0 && o.totalPaise > 0) refunds += Math.round((o.refundedPaise * (o.totalPaise - o.taxPaise)) / o.totalPaise);
    for (const g of o.gatewayPayments) { gatewayFees += g.feePaise; gatewayFeeGst += g.taxPaise; }
  }

  const rows = [...products.values()].map((p) => {
    p.profit = p.revenue - p.cogs;
    p.marginPct = p.revenueCosted > 0 ? ((p.revenueCosted - p.cogs) / p.revenueCosted) * 100 : null;
    return p;
  }).sort((a, b) => b.revenue - a.revenue);

  const courierCost = courier != null ? courier * orders.length : 0;
  const grossProfit = revenue - cogs;
  const net = grossProfit - discounts + shippingIncome - courierCost - gatewayFees - refunds;

  return {
    orders: orders.length,
    revenue, cogs, grossProfit,
    grossMarginPct: revenue ? (grossProfit / revenue) * 100 : null,
    discounts, shippingIncome, courier, courierCost, gatewayFees, gatewayFeeGst, refunds, net,
    netMarginPct: revenue ? (net / revenue) * 100 : null,
    missingLines,
    products: rows,
    lowMargin: rows.filter((p) => p.missingUnits === 0 && p.marginPct != null && p.marginPct < LOW_MARGIN_PCT).sort((a, b) => (a.marginPct ?? 0) - (b.marginPct ?? 0)),
  };
}

/** Every pack with its cost, for the cost editor. */
export async function variantCosts() {
  const list = await db.variant.findMany({
    include: { product: { select: { name: true, gstRatePct: true, isActive: true } }, batches: { where: { costPaise: { not: null } }, orderBy: { createdAt: "desc" }, take: 1, select: { batchNo: true, costPaise: true } } },
    orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }],
  });
  return list.map((v) => {
    const exGst = v.pricePaise - inclusiveTax(v.pricePaise, v.product.gstRatePct);
    return {
      id: v.id, sku: v.sku, label: v.label, product: v.product.name, active: v.isActive && v.product.isActive,
      pricePaise: v.pricePaise, exGst, costPaise: v.costPaise, latestBatch: v.batches[0] ?? null,
      marginPct: v.costPaise != null && exGst > 0 ? ((exGst - v.costPaise) / exGst) * 100 : null,
    };
  });
}
