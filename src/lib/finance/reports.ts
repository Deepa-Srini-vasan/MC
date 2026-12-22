import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { orderTaxLines } from "@/lib/finance/tax";

/**
 * Sales reporting. All dates are Indian Standard Time (UTC+5:30), whatever the server's timezone.
 * "Sales" counts orders that are confirmed or further along (not unpaid, unconfirmed COD,
 * cancelled, returned-to-origin or refunded).
 */

export const SALE_STATUSES = ["CONFIRMED", "PACKED", "SHIPPED", "DELIVERED", "RETURN_REQUESTED"];
const IST_MS = 330 * 60_000;
const DAY = 86_400_000;

/** "YYYY-MM-DD" of a moment, in IST. */
export const istDay = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
/** Start of an IST calendar day as a UTC Date. */
export const istStart = (day: string) => new Date(Date.parse(`${day}T00:00:00+05:30`));
const addDays = (day: string, n: number) => istDay(new Date(istStart(day).getTime() + n * DAY + 1));

export type Channel = "ALL" | "RETAIL" | "B2B";
export type Range = { from: string; to: string; channel: Channel };

export const PRESETS = [
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "month", label: "This month" },
  { key: "lastmonth", label: "Last month" },
  { key: "fy", label: "This financial year" },
] as const;

export function presetRange(key: string): { from: string; to: string } {
  const today = istDay(new Date());
  const [y, m] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  switch (key) {
    case "today": return { from: today, to: today };
    case "7d": return { from: addDays(today, -6), to: today };
    case "month": return { from: `${y}-${pad(m)}-01`, to: today };
    case "lastmonth": {
      const ly = m === 1 ? y - 1 : y, lm = m === 1 ? 12 : m - 1;
      return { from: `${ly}-${pad(lm)}-01`, to: addDays(`${y}-${pad(m)}-01`, -1) };
    }
    case "fy": return { from: `${m >= 4 ? y : y - 1}-04-01`, to: today }; // Indian FY starts 1 April
    default: return { from: addDays(today, -29), to: today };
  }
}

/** Reads ?from&to&channel&preset, falling back to the last 30 days. Swaps reversed dates. */
export function parseRange(sp: Record<string, string | undefined>): Range & { preset?: string } {
  const valid = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));
  const channel: Channel = sp.channel === "RETAIL" || sp.channel === "B2B" ? sp.channel : "ALL";
  if (valid(sp.from) && valid(sp.to)) {
    const [from, to] = sp.from! <= sp.to! ? [sp.from!, sp.to!] : [sp.to!, sp.from!];
    return { from, to, channel };
  }
  const preset = PRESETS.some((p) => p.key === sp.preset) ? sp.preset! : "30d";
  return { ...presetRange(preset), channel, preset };
}

const whereFor = (r: Range): Prisma.OrderWhereInput => ({
  status: { in: SALE_STATUSES },
  createdAt: { gte: istStart(r.from), lt: istStart(addDays(r.to, 1)) },
  ...(r.channel === "ALL" ? {} : { channel: r.channel }),
});

export const reportOrderInclude = {
  items: { include: { variant: { include: { product: { include: { category: true } } } } } },
  user: { select: { id: true, name: true, phone: true } },
  business: { select: { businessName: true, gstin: true } },
} satisfies Prisma.OrderInclude;
export type ReportOrder = Prisma.OrderGetPayload<{ include: typeof reportOrderInclude }>;

export function salesOrders(r: Range) {
  return db.order.findMany({ where: whereFor(r), include: reportOrderInclude, orderBy: { createdAt: "asc" } });
}

/** Discounts include automatic offers (Order.discountPaise holds coupon + offer + other discounts). */
function kpis(orders: { totalPaise: number; taxPaise: number; discountPaise: number; pointsValuePaise: number }[]) {
  const sales = orders.reduce((s, o) => s + o.totalPaise, 0);
  return {
    sales,
    orders: orders.length,
    aov: orders.length ? Math.round(sales / orders.length) : 0,
    gst: orders.reduce((s, o) => s + o.taxPaise, 0),
    discounts: orders.reduce((s, o) => s + o.discountPaise + o.pointsValuePaise, 0),
  };
}

export async function buildReport(r: Range) {
  const days = Math.round((istStart(r.to).getTime() - istStart(r.from).getTime()) / DAY) + 1;
  const prev: Range = { ...r, from: addDays(r.from, -days), to: addDays(r.from, -1) };
  const [orders, prevOrders, refunds] = await Promise.all([
    salesOrders(r),
    db.order.findMany({ where: whereFor(prev), select: { totalPaise: true, taxPaise: true, discountPaise: true, pointsValuePaise: true } }),
    db.orderEvent.findMany({
      where: { status: "REFUNDED", createdAt: { gte: istStart(r.from), lt: istStart(addDays(r.to, 1)) }, ...(r.channel === "ALL" ? {} : { order: { channel: r.channel } }) },
      // The money actually given back (a partial refund is not the whole order total), each order once.
      select: { orderId: true, order: { select: { totalPaise: true, refundedPaise: true } } },
    }).then((es) => [...new Map(es.map((e) => [e.orderId, e])).values()]),
  ]);

  // Daily series (weekly buckets for long ranges so the chart stays readable).
  const bucketDays = days > 92 ? 7 : 1;
  const buckets: { start: string; end: string; sales: number; orders: number }[] = [];
  for (let d = r.from; d <= r.to; d = addDays(d, bucketDays)) {
    const end = addDays(d, bucketDays - 1);
    buckets.push({ start: d, end: end > r.to ? r.to : end, sales: 0, orders: 0 });
  }
  for (const o of orders) {
    const day = istDay(o.createdAt);
    const b = buckets.find((x) => day >= x.start && day <= x.end);
    if (b) { b.sales += o.totalPaise; b.orders++; }
  }

  // Products and categories by revenue (product line value after its share of discounts, incl. GST).
  const products = new Map<string, { name: string; variant: string; sku: string; units: number; revenue: number }>();
  const categories = new Map<string, { name: string; revenue: number; units: number }>();
  const settings = await getSettings();
  for (const o of orders) {
    const { lines } = orderTaxLines(o, settings.shippingGstPct);
    for (const it of o.items) {
      const line = lines.find((l) => l.key === it.id)!;
      const p = products.get(it.variantId) ?? { name: it.productName, variant: it.variantLabel, sku: it.sku, units: 0, revenue: 0 };
      p.units += it.qty; p.revenue += line.gross;
      products.set(it.variantId, p);
      const cat = it.variant.product.category;
      const c = categories.get(cat.id) ?? { name: cat.name, revenue: 0, units: 0 };
      c.revenue += line.gross; c.units += it.qty;
      categories.set(cat.id, c);
    }
  }

  const group = <K extends string>(keyOf: (o: ReportOrder) => K) => {
    const m = new Map<K, { key: K; sales: number; orders: number }>();
    for (const o of orders) {
      const k = keyOf(o);
      const g = m.get(k) ?? { key: k, sales: 0, orders: 0 };
      g.sales += o.totalPaise; g.orders++;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.sales - a.sales);
  };

  const customers = new Map<string, { name: string; detail: string; sales: number; orders: number }>();
  for (const o of orders) {
    const id = o.business ? `b:${o.businessId}` : `u:${o.userId}`;
    const c = customers.get(id) ?? { name: o.business?.businessName ?? o.user.name ?? o.shipName, detail: o.business ? `Business · ${o.business.gstin}` : o.user.phone, sales: 0, orders: 0 };
    c.sales += o.totalPaise; c.orders++;
    customers.set(id, c);
  }

  // New customers: first ever sale falls inside the range.
  const buyerIds = [...new Set(orders.map((o) => o.userId))];
  const earlier = buyerIds.length
    ? await db.order.findMany({ where: { userId: { in: buyerIds }, status: { in: SALE_STATUSES }, createdAt: { lt: istStart(r.from) } }, select: { userId: true }, distinct: ["userId"] })
    : [];
  const newCustomers = buyerIds.length - earlier.length;

  return {
    range: r,
    days,
    bucketDays,
    current: { ...kpis(orders), newCustomers, refunds: refunds.reduce((s, e) => s + (e.order.refundedPaise || e.order.totalPaise), 0), refundCount: refunds.length },
    previous: kpis(prevOrders),
    buckets,
    products: [...products.values()].sort((a, b) => b.revenue - a.revenue),
    categories: [...categories.values()].sort((a, b) => b.revenue - a.revenue),
    payments: group((o) => o.paymentMethod),
    channels: group((o) => o.channel),
    states: group((o) => o.shipState).slice(0, 10),
    customers: [...customers.values()].sort((a, b) => b.sales - a.sales).slice(0, 10),
  };
}

export type Report = Awaited<ReturnType<typeof buildReport>>;

/* ---------------- GST filing (GSTR-1) with credit notes ---------------- */

/**
 * Invoices for GST returns. Same as sales, plus invoices that were later reduced by a credit note
 * (refunded, cancelled after payment, returned to origin) and paid orders cancelled but not yet
 * refunded: once an invoice is issued it stays in the month it was issued, and the credit note
 * reduces the month the note is issued in. Unpaid cancelled orders are cancelled invoices (left out).
 */
const gstInvoiceWhere = (r: Range): Prisma.OrderWhereInput => ({
  createdAt: { gte: istStart(r.from), lt: istStart(addDays(r.to, 1)) },
  ...(r.channel === "ALL" ? {} : { channel: r.channel }),
  OR: [
    { status: { in: SALE_STATUSES } },
    { status: "CANCELLED", paymentStatus: { in: ["REFUND_PENDING", "PART_PAID"] } },
    { status: { in: ["CANCELLED", "RTO", "REFUNDED"] }, creditNotes: { some: {} } },
  ],
});

export function gstInvoiceOrders(r: Range) {
  return db.order.findMany({ where: gstInvoiceWhere(r), include: reportOrderInclude, orderBy: { createdAt: "asc" } });
}

/** Credit notes issued in the range (Indian time), with the order they reduce. */
export function creditNotesInRange(r: Range, extra: Prisma.CreditNoteWhereInput = {}) {
  return db.creditNote.findMany({
    where: {
      createdAt: { gte: istStart(r.from), lt: istStart(addDays(r.to, 1)) },
      ...(r.channel === "ALL" ? {} : { order: { channel: r.channel } }),
      ...extra,
    },
    include: { order: { select: { id: true, number: true, createdAt: true, shipState: true, shipName: true, gstin: true, totalPaise: true, channel: true, userId: true, business: { select: { businessName: true } } } } },
    orderBy: { createdAt: "asc" },
  });
}
export type CreditNoteRow = Awaited<ReturnType<typeof creditNotesInRange>>[number];

/**
 * B2C (large) invoices go to GSTR-1 table 5 (B2CL) instead of B2CS: inter-state, to an unregistered
 * buyer, invoice value above ₹1,00,000 (limit from 1 Aug 2024, Notification 12/2024-CT;
 * TODO(verify) with the accountant if it changes).
 */
export const B2CL_LIMIT_PAISE = 1_00_000_00;
export const isB2CL = (o: { gstin: string | null; shipState: string; totalPaise: number }, intra: boolean) => !o.gstin && !intra && o.totalPaise > B2CL_LIMIT_PAISE;

/* ---------------- Sales by campaign and by staff member ---------------- */

/**
 * Orders placed in the range for the campaign and staff tables: everything except cancelled orders
 * and online orders never paid for (PENDING_PAYMENT, which would count abandoned payments as sales).
 * Wider than SALE_STATUSES on purpose: an unconfirmed COD order still came from that campaign / staff member.
 */
const placedWhere = (r: Range): Prisma.OrderWhereInput => ({
  createdAt: { gte: istStart(r.from), lt: istStart(addDays(r.to, 1)) },
  ...(r.channel === "ALL" ? {} : { channel: r.channel }),
  status: { notIn: ["CANCELLED", "PENDING_PAYMENT"] },
});

export type CampaignRow = { kind: "utm" | "none" | "staff"; source: string | null; medium: string | null; campaign: string | null; orders: number; revenue: number; aov: number };

/** Orders grouped by utm source / medium / campaign, plus "no campaign" and "entered by staff" rows. Revenue = order totals incl. GST. */
export async function salesByCampaign(r: Range): Promise<CampaignRow[]> {
  const orders = await db.order.findMany({ where: placedWhere(r), select: { totalPaise: true, utmSource: true, utmMedium: true, utmCampaign: true, source: true } });
  const m = new Map<string, CampaignRow>();
  for (const o of orders) {
    const tagged = !!(o.utmSource || o.utmMedium || o.utmCampaign);
    const kind: CampaignRow["kind"] = tagged ? "utm" : o.source !== "WEB" ? "staff" : "none";
    const key = kind === "utm" ? `${o.utmSource}|${o.utmMedium}|${o.utmCampaign}` : kind;
    const g = m.get(key) ?? { kind, source: tagged ? o.utmSource : null, medium: tagged ? o.utmMedium : null, campaign: tagged ? o.utmCampaign : null, orders: 0, revenue: 0, aov: 0 };
    g.orders++; g.revenue += o.totalPaise;
    m.set(key, g);
  }
  const rows = [...m.values()].map((g) => ({ ...g, aov: g.orders ? Math.round(g.revenue / g.orders) : 0 }));
  // Campaigns first (by revenue), then the catch-all rows.
  return rows.sort((a, b) => Number(a.kind !== "utm") - Number(b.kind !== "utm") || b.revenue - a.revenue);
}

export type StaffSalesRow = {
  phone: string; name: string | null;
  orders: number; revenue: number; aov: number; cancelled: number;
  entered: number; quotes: number; codConfirmed: number;
};

/**
 * Sales credited to staff members in the range:
 *  - orders they entered by hand (Order.createdBy: phone / WhatsApp / store orders),
 *  - business orders from a quote they sent (Quote.sentBy; older quotes from the "sent quote" activity log),
 * with the cancelled ones counted separately, plus COD orders they confirmed in the range
 * (OrderEvent CONFIRMED on a COD order with a staff actor; customer "YES" replies are actor "customer").
 */
export async function salesByStaff(r: Range): Promise<StaffSalesRow[]> {
  const inRange = { gte: istStart(r.from), lt: istStart(addDays(r.to, 1)) };
  const channel = r.channel === "ALL" ? {} : { channel: r.channel };
  const [orders, codEvents] = await Promise.all([
    db.order.findMany({
      where: { createdAt: inRange, ...channel, status: { not: "PENDING_PAYMENT" }, OR: [{ createdBy: { not: null } }, { quoteId: { not: null } }] },
      select: { totalPaise: true, status: true, createdBy: true, quote: { select: { number: true, sentBy: true } } },
    }),
    db.orderEvent.findMany({
      where: { status: "CONFIRMED", createdAt: inRange, actor: { notIn: ["system", "customer"] }, order: { paymentMethod: "COD", ...channel } },
      select: { actor: true, orderId: true },
    }),
  ]);
  // Quotes sent before Quote.sentBy existed: the latest "sent quote" activity for that quote number.
  const missing = [...new Set(orders.filter((o) => !o.createdBy && o.quote && !o.quote.sentBy).map((o) => o.quote!.number))];
  const legacy = new Map<string, string>();
  if (missing.length) {
    const logs = await db.activityLog.findMany({ where: { area: "b2b", action: "sent quote", target: { in: missing } }, orderBy: { createdAt: "asc" }, select: { target: true, actor: true } });
    for (const l of logs) if (l.target) legacy.set(l.target, l.actor);
  }

  const m = new Map<string, StaffSalesRow>();
  const row = (phone: string) => {
    const g = m.get(phone) ?? { phone, name: null, orders: 0, revenue: 0, aov: 0, cancelled: 0, entered: 0, quotes: 0, codConfirmed: 0 };
    m.set(phone, g);
    return g;
  };
  for (const o of orders) {
    const phone = o.createdBy ?? o.quote?.sentBy ?? (o.quote ? legacy.get(o.quote.number) : undefined);
    if (!phone) continue;
    const g = row(phone);
    if (o.status === "CANCELLED") { g.cancelled++; continue; }
    g.orders++; g.revenue += o.totalPaise;
    if (o.createdBy) g.entered++; else g.quotes++;
  }
  // One confirmation per order per staff member (a re-confirm after a status mix-up isn't counted twice).
  const seen = new Set<string>();
  for (const e of codEvents) {
    const k = `${e.actor}|${e.orderId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    row(e.actor).codConfirmed++;
  }
  const people = m.size ? await db.user.findMany({ where: { phone: { in: [...m.keys()] } }, select: { phone: true, name: true } }) : [];
  const nameOf = new Map(people.map((p) => [p.phone, p.name]));
  return [...m.values()]
    .map((g) => ({ ...g, name: nameOf.get(g.phone) ?? null, aov: g.orders ? Math.round(g.revenue / g.orders) : 0 }))
    .sort((a, b) => b.revenue - a.revenue || b.codConfirmed - a.codConfirmed);
}
