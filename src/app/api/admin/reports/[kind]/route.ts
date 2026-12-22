import { db } from "@/lib/core/db";
import { BUCKET_LABEL, CLEARANCE_PREFIX, daysLeft, expiryBucket } from "@/lib/catalog/expiryRules";
import { requireStaff } from "@/lib/auth/auth";
import { parseRange, salesOrders, istDay, gstInvoiceOrders, creditNotesInRange, isB2CL, salesByCampaign, salesByStaff } from "@/lib/finance/reports";
import { orderTaxLines, isIntraState } from "@/lib/finance/tax";
import { parseCreditLines } from "@/lib/finance/creditNotes";
import { getSettings } from "@/lib/core/settings";
import { GST_STATE_CODES } from "@/lib/finance/gstin";
import { toCsv, inr } from "@/lib/core/csv";

const STATE_CODE = Object.fromEntries(Object.entries(GST_STATE_CODES).map(([code, name]) => [name.toLowerCase(), code]));
/** Plain descriptions for the HSN codes used in this catalogue; anything else falls back to the product name. */
const HSN_DESC: Record<string, string> = {
  "1901": "Food preparations of cereals (health mixes)",
  "1902": "Pasta and noodles",
  "1904": "Prepared cereal foods (muesli, flakes, crunch)",
  "1905": "Bakery products and biscuits",
  "996812": "Courier and shipping services",
  "998599": "Gift wrapping (support services)",
};
/** Reports that follow GST rules: invoices stay in the month issued; credit notes reduce the month they're issued in. */
const GST_KINDS = ["gstr1-b2b", "gstr1-b2cl", "gstr1-b2cs", "gstr1-hsn", "gstr1-cdnr", "gstr1-cdnur", "gst-summary"];
const uqc = (hsn: string) => (hsn.startsWith("99") ? "OTH-OTHERS" : "NOS-NUMBERS");
const placeOfSupply = (state: string) => `${STATE_CODE[state.toLowerCase()] ?? "??"}-${state}`;
/** dd-Mon-yy, the date format the GST offline tool expects (e.g. 05-Nov-26). */
const gstDate = (d: Date) => {
  const [y, m, day] = istDay(d).split("-");
  return `${day}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]}-${y.slice(2)}`;
};

export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  // The expiry report is also for inventory staff (Inventory → Expiry report).
  const staff = (await requireStaff("reports")) ?? (kind === "expiry" ? await requireStaff("inventory") : null);
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const range = parseRange(sp);
  const settings = await getSettings();
  const suffix = `${range.from}_to_${range.to}${range.channel === "ALL" ? "" : `_${range.channel.toLowerCase()}`}`;
  let header: string[] = [];
  let rows: (string | number | null)[][] = [];
  let name = kind;

  if (kind === "stock") {
    const now = new Date();
    const batches = await db.batch.findMany({ where: { qtyOnHand: { gt: 0 } }, include: { variant: { include: { product: true } } }, orderBy: [{ variant: { sku: "asc" } }, { expiryDate: "asc" }] });
    // Cost (before GST) is what the books use; batch cost first, then the pack's default cost. Blank when neither is set.
    header = ["SKU", "Product", "Pack", "Batch", "Mfg date", "Expiry date", "Expired", "Units on hand", "Cost (₹)", "Value at cost (₹)", "Selling price (₹)", "Value at selling price (₹)", "MRP (₹)", "Value at MRP (₹)"];
    rows = batches.map((b) => {
      const cost = b.costPaise ?? b.variant.costPaise ?? null;
      return [
        b.variant.sku, b.variant.product.name, b.variant.label, b.batchNo, istDay(b.mfgDate), istDay(b.expiryDate), b.expiryDate <= now ? "Yes" : "No",
        b.qtyOnHand, cost == null ? "" : inr(cost), cost == null ? "" : inr(cost * b.qtyOnHand),
        inr(b.variant.pricePaise), inr(b.variant.pricePaise * b.qtyOnHand), inr(b.variant.mrpPaise), inr(b.variant.mrpPaise * b.qtyOnHand),
      ];
    });
    name = `stock-valuation_${istDay(now)}`;
  } else if (kind === "expiry") {
    // QA-109: batches expiring within the window (default 90 days), expired ones included.
    const now = new Date();
    const win = [30, 60, 90, 180].find((d) => String(d) === new URL(req.url).searchParams.get("days")) ?? 90;
    const batches = await db.batch.findMany({
      where: { qtyOnHand: { gt: 0 }, recalledAt: null, expiryDate: { lte: new Date(now.getTime() + win * 86400000) } },
      include: { variant: { include: { product: true } }, warehouse: { select: { code: true } } }, orderBy: { expiryDate: "asc" },
    });
    const clear = new Map((await db.offer.findMany({ where: { isActive: true, appliesTo: "VARIANT", name: { startsWith: CLEARANCE_PREFIX }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, select: { targetIds: true, value: true } })).map((o) => [o.targetIds, o.value]));
    header = ["SKU", "Product", "Pack", "Batch", "Warehouse", "Expiry date", "Days left", "Status", "Units on hand", "Cost (₹)", "Value at cost (₹)", "Selling price (₹)", "Value at selling price (₹)", "Clearance offer"];
    rows = batches.map((b) => {
      const d = daysLeft(b.expiryDate, now);
      const cost = b.costPaise ?? b.variant.costPaise ?? null;
      return [b.variant.sku, b.variant.product.name, b.variant.label, b.batchNo, b.warehouse.code, istDay(b.expiryDate), d, BUCKET_LABEL[expiryBucket(d)], b.qtyOnHand,
        cost == null ? "" : inr(cost), cost == null ? "" : inr(cost * b.qtyOnHand), inr(b.variant.pricePaise), inr(b.variant.pricePaise * b.qtyOnHand), clear.has(b.variantId) ? `${clear.get(b.variantId)}% off` : ""];
    });
    name = `expiry-report_${win}-days_${istDay(now)}`;
  } else if (kind === "campaigns") {
    // Placed orders (not cancelled, not unpaid online) by utm source / medium / campaign.
    const label = { none: "No campaign (direct or not tracked)", staff: "Entered by staff (phone / WhatsApp / store)", utm: "" };
    header = ["Source", "Medium", "Campaign", "Orders", "Revenue incl. GST (₹)", "Average order (₹)"];
    rows = (await salesByCampaign(range)).map((g) => [g.kind === "utm" ? g.source : label[g.kind], g.medium, g.campaign, g.orders, inr(g.revenue), inr(g.aov)]);
    name = `sales-by-campaign_${suffix}`;
  } else if (kind === "staff") {
    header = ["Staff member", "Phone", "Orders", "Revenue incl. GST (₹)", "Average order (₹)", "Cancelled", "Entered by hand", "From quotes sent", "COD orders confirmed"];
    rows = (await salesByStaff(range)).map((g) => [g.name ?? "", g.phone, g.orders, inr(g.revenue), inr(g.aov), g.cancelled, g.entered, g.quotes, g.codConfirmed]);
    name = `sales-by-staff_${suffix}`;
  } else {
    const gst = GST_KINDS.includes(kind);
    const orders = gst ? await gstInvoiceOrders(range) : await salesOrders(range);
    const taxed = orders.map((o) => ({ o, t: orderTaxLines(o, settings.shippingGstPct) }));
    // Credit notes issued in the period, classified by their original invoice.
    const notes = gst
      ? (await creditNotesInRange(range)).map((c) => {
          const intra = isIntraState(c.order.shipState);
          return { c, intra, b2cl: isB2CL(c.order, intra), lines: parseCreditLines(c.lines) };
        })
      : [];
    const byRate = <T extends { gstRatePct?: number; rate?: number; taxablePaise?: number; taxable?: number }>(ls: T[]) => {
      const m = new Map<number, number>();
      for (const l of ls) {
        const rate = l.gstRatePct ?? l.rate ?? 0;
        m.set(rate, (m.get(rate) ?? 0) + (l.taxablePaise ?? l.taxable ?? 0));
      }
      return [...m].sort((a, b) => a[0] - b[0]);
    };

    switch (kind) {
      case "orders":
        header = ["Order", "Date", "Channel", "Customer", "Phone", "GSTIN", "City", "State", "Status", "Payment method", "Payment status",
          "Goods (₹)", "Discount (₹)", "Points used (₹)", "Shipping (₹)", "COD fee (₹)", "Taxable value (₹)", "CGST (₹)", "SGST (₹)", "IGST (₹)", "Total (₹)", "Coupon / referral", "PO number"];
        rows = taxed.map(({ o, t }) => [
          o.number, istDay(o.createdAt), o.channel, o.business?.businessName ?? o.shipName, o.shipPhone, o.gstin, o.shipCity, o.shipState, o.status,
          o.paymentMethod, o.paymentStatus, inr(o.subtotalPaise), inr(o.discountPaise), inr(o.pointsValuePaise), inr(o.shippingPaise), inr(o.codFeePaise),
          inr(t.totals.taxable), inr(t.totals.cgst), inr(t.totals.sgst), inr(t.totals.igst), inr(o.totalPaise), o.couponCode, o.poNumber,
        ]);
        break;

      case "items":
        header = ["Order", "Date", "Channel", "State", "SKU", "Description", "Pack", "HSN/SAC", "GST rate %", "Qty", "Line value after discounts (₹)", "Taxable value (₹)", "CGST (₹)", "SGST (₹)", "IGST (₹)", "Batches"];
        rows = taxed.flatMap(({ o, t }) => t.lines.map((l) => [
          o.number, istDay(o.createdAt), o.channel, o.shipState, l.sku, l.description, l.variantLabel, l.hsn, l.rate, l.qty,
          inr(l.gross), inr(l.taxable), inr(l.cgst), inr(l.sgst), inr(l.igst), l.batches,
        ]));
        break;

      case "gstr1-b2b": {
        header = ["GSTIN/UIN of Recipient", "Receiver Name", "Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Reverse Charge", "Applicable % of Tax Rate", "Invoice Type", "E-Commerce GSTIN", "Rate", "Taxable Value", "Cess Amount"];
        for (const { o, t } of taxed.filter(({ o }) => o.gstin)) {
          const byRate = new Map<number, number>();
          for (const l of t.lines) byRate.set(l.rate, (byRate.get(l.rate) ?? 0) + l.taxable);
          for (const [rate, taxable] of [...byRate].sort((a, b) => a[0] - b[0])) {
            rows.push([o.gstin, o.business?.businessName ?? o.shipName, o.number, gstDate(o.createdAt), inr(o.totalPaise), placeOfSupply(o.shipState), "N", "", "Regular B2B", "", rate, inr(taxable), 0]);
          }
        }
        break;
      }

      case "gstr1-b2cl": {
        // Table 5: inter-state invoices to unregistered buyers above the B2CL limit, by rate.
        header = ["Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN"];
        for (const { o, t } of taxed.filter(({ o, t }) => isB2CL(o, t.intra))) {
          for (const [rate, taxable] of byRate(t.lines)) rows.push([o.number, gstDate(o.createdAt), inr(o.totalPaise), placeOfSupply(o.shipState), "", rate, inr(taxable), 0, ""]);
        }
        break;
      }

      case "gstr1-b2cs": {
        // Table 7: other sales to unregistered buyers, net of credit notes issued in the period
        // against such sales (GSTR-1 has no separate credit note table for B2C small).
        header = ["Type", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN"];
        const m = new Map<string, { pos: string; rate: number; taxable: number }>();
        const add = (state: string, rate: number, taxable: number) => {
          const k = `${state}|${rate}`;
          const g = m.get(k) ?? { pos: placeOfSupply(state), rate, taxable: 0 };
          g.taxable += taxable;
          m.set(k, g);
        };
        for (const { o, t } of taxed.filter(({ o, t }) => !o.gstin && !isB2CL(o, t.intra))) for (const l of t.lines) add(o.shipState, l.rate, l.taxable);
        for (const n of notes.filter((n) => !n.c.order.gstin && !n.b2cl)) for (const l of n.lines) add(n.c.order.shipState, l.gstRatePct, -l.taxablePaise);
        rows = [...m.values()].filter((g) => g.taxable !== 0).sort((a, b) => a.pos.localeCompare(b.pos) || a.rate - b.rate).map((g) => ["OE", g.pos, "", g.rate, inr(g.taxable), 0, ""]);
        break;
      }

      case "gstr1-cdnr": {
        // Table 9B: credit notes to registered buyers (GSTIN), one row per rate.
        header = ["GSTIN/UIN of Recipient", "Receiver Name", "Note Number", "Note Date", "Note Type", "Place Of Supply", "Reverse Charge", "Note Supply Type", "Note Value", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount"];
        for (const { c, lines } of notes.filter((n) => n.c.order.gstin)) {
          for (const [rate, taxable] of byRate(lines)) {
            rows.push([c.order.gstin, c.order.business?.businessName ?? c.order.shipName, c.number, gstDate(c.createdAt), "C", placeOfSupply(c.order.shipState), "N", "Regular B2B", inr(c.totalPaise), "", rate, inr(taxable), 0]);
          }
        }
        break;
      }

      case "gstr1-cdnur": {
        // Table 9B: credit notes to unregistered buyers against B2CL (large inter-state) invoices.
        header = ["UR Type", "Note Number", "Note Date", "Note Type", "Place Of Supply", "Note Value", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount"];
        for (const { c, lines } of notes.filter((n) => !n.c.order.gstin && n.b2cl)) {
          for (const [rate, taxable] of byRate(lines)) rows.push(["B2CL", c.number, gstDate(c.createdAt), "C", placeOfSupply(c.order.shipState), inr(c.totalPaise), "", rate, inr(taxable), 0]);
        }
        break;
      }

      case "gstr1-hsn": {
        header = ["HSN", "Description", "UQC", "Total Quantity", "Total Value", "Rate", "Taxable Value", "Integrated Tax Amount", "Central Tax Amount", "State/UT Tax Amount", "Cess Amount"];
        const m = new Map<string, { hsn: string; desc: string; rate: number; qty: number; value: number; taxable: number; igst: number; cgst: number; sgst: number }>();
        const slot = (hsn: string, rate: number, desc: string) => {
          const k = `${hsn}|${rate}`;
          const g = m.get(k) ?? { hsn, desc: HSN_DESC[hsn] ?? desc, rate, qty: 0, value: 0, taxable: 0, igst: 0, cgst: 0, sgst: 0 };
          m.set(k, g);
          return g;
        };
        for (const { t } of taxed) {
          for (const l of t.lines) {
            const g = slot(l.hsn, l.rate, l.description);
            g.qty += l.qty; g.value += l.gross; g.taxable += l.taxable; g.igst += l.igst; g.cgst += l.cgst; g.sgst += l.sgst;
          }
        }
        // Table 12 is net of credit notes issued in the period (units taken back and value reduced).
        for (const { lines } of notes) {
          for (const l of lines) {
            const g = slot(l.hsn, l.gstRatePct, l.description);
            g.qty -= l.qty; g.value -= l.grossPaise; g.taxable -= l.taxablePaise; g.igst -= l.igstPaise; g.cgst -= l.cgstPaise; g.sgst -= l.sgstPaise;
          }
        }
        rows = [...m.values()].filter((g) => g.qty !== 0 || g.value !== 0).sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate)
          .map((g) => [g.hsn, g.desc, uqc(g.hsn), g.qty, inr(g.value), g.rate, inr(g.taxable), inr(g.igst), inr(g.cgst), inr(g.sgst), 0]);
        break;
      }

      case "gst-summary": {
        header = ["GST rate %", "Supply type", "Invoices / credit notes", "Taxable value (₹)", "CGST (₹)", "SGST (₹)", "IGST (₹)", "Total tax (₹)", "Value incl. GST (₹)"];
        const m = new Map<string, { rate: number; type: string; inv: Set<string>; taxable: number; cgst: number; sgst: number; igst: number; gross: number }>();
        for (const { o, t } of taxed) {
          for (const l of t.lines) {
            const type = `${o.gstin ? "B2B" : "B2C"} · ${t.intra ? "within state" : "other state"}`;
            const k = `${l.rate}|${type}`;
            const g = m.get(k) ?? { rate: l.rate, type, inv: new Set<string>(), taxable: 0, cgst: 0, sgst: 0, igst: 0, gross: 0 };
            g.inv.add(o.number); g.taxable += l.taxable; g.cgst += l.cgst; g.sgst += l.sgst; g.igst += l.igst; g.gross += l.gross;
            m.set(k, g);
          }
        }
        // Credit notes issued in the period, as negative rows.
        for (const { c, intra, lines } of notes) {
          for (const l of lines) {
            const type = `Credit notes · ${c.order.gstin ? "B2B" : "B2C"} · ${intra ? "within state" : "other state"}`;
            const k = `${l.gstRatePct}|${type}`;
            const g = m.get(k) ?? { rate: l.gstRatePct, type, inv: new Set<string>(), taxable: 0, cgst: 0, sgst: 0, igst: 0, gross: 0 };
            g.inv.add(c.number); g.taxable -= l.taxablePaise; g.cgst -= l.cgstPaise; g.sgst -= l.sgstPaise; g.igst -= l.igstPaise; g.gross -= l.grossPaise;
            m.set(k, g);
          }
        }
        const list = [...m.values()].sort((a, b) => a.rate - b.rate || a.type.localeCompare(b.type));
        rows = list.map((g) => [g.rate, g.type, g.inv.size, inr(g.taxable), inr(g.cgst), inr(g.sgst), inr(g.igst), inr(g.cgst + g.sgst + g.igst), inr(g.gross)]);
        const sum = (f: (g: (typeof list)[number]) => number) => list.reduce((s, g) => s + f(g), 0);
        rows.push([notes.length ? "Net total" : "Total", notes.length ? `${orders.length} invoices less ${notes.length} credit notes` : "", orders.length, inr(sum((g) => g.taxable)), inr(sum((g) => g.cgst)), inr(sum((g) => g.sgst)), inr(sum((g) => g.igst)), inr(sum((g) => g.cgst + g.sgst + g.igst)), inr(sum((g) => g.gross))]);
        break;
      }

      case "customers": {
        header = ["Customer", "Type", "Phone", "GSTIN", "Orders in period", "Spent in period (₹)", "First order in period", "Last order in period"];
        const m = new Map<string, { name: string; type: string; phone: string; gstin: string | null; orders: number; spent: number; first: Date; last: Date }>();
        for (const o of orders) {
          const k = o.businessId ? `b:${o.businessId}` : `u:${o.userId}`;
          const g = m.get(k) ?? { name: o.business?.businessName ?? o.user.name ?? o.shipName, type: o.businessId ? "Business" : "Retail", phone: o.user.phone, gstin: o.business?.gstin ?? null, orders: 0, spent: 0, first: o.createdAt, last: o.createdAt };
          g.orders++; g.spent += o.totalPaise; g.last = o.createdAt;
          m.set(k, g);
        }
        rows = [...m.values()].sort((a, b) => b.spent - a.spent).map((g) => [g.name, g.type, g.phone, g.gstin, g.orders, inr(g.spent), istDay(g.first), istDay(g.last)]);
        break;
      }

      default:
        return new Response("Unknown report", { status: 404 });
    }
    name = `${kind}_${suffix}`;
  }

  return new Response(toCsv(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="nutri-foodzee_${name}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
