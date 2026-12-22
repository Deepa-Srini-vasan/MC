import type { BusinessAccount } from "@prisma/client";
import { slabsFrom, slabPctFor, nextSlab, slabUnitPaise, type Slab } from "@/lib/b2b/b2bSlabs";
import { db } from "@/lib/core/db";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { getSettings, type StoreSettings } from "@/lib/core/settings";
import { inclusiveTax, type PricedLine, type Quote } from "@/lib/catalog/pricing";
import { readSession } from "@/lib/auth/auth";
import { redirect } from "next/navigation";

export const TIERS = {
  DISTRIBUTOR: { label: "Distributor", settingKey: "tierDiscountDistributor" },
  RETAILER: { label: "Retailer / supermarket", settingKey: "tierDiscountRetailer" },
  CORPORATE: { label: "Corporate gifting", settingKey: "tierDiscountCorporate" },
  INSTITUTION: { label: "Institution (school, gym, hospital)", settingKey: "tierDiscountInstitution" },
} as const;
export type Tier = keyof typeof TIERS;
export const isTier = (t: string): t is Tier => t in TIERS;

export const BUSINESS_STATUS_LABEL: Record<string, string> = {
  PENDING: "Waiting for approval",
  APPROVED: "Approved",
  REJECTED: "Not approved",
  SUSPENDED: "Suspended",
};

export const B2B_PAYMENT_LABEL: Record<string, string> = {
  CREDIT: "On credit",
  BANK_TRANSFER: "Bank transfer (NEFT/RTGS)",
  ONLINE: "Pay online now",
  ADVANCE: "Part advance by bank transfer",
};

export const MEMBER_ROLES = {
  OWNER: { label: "Owner", can: "Everything, including managing the team" },
  BUYER: { label: "Buyer", can: "Place orders, request and accept quotes, see the statement" },
  ACCOUNTS: { label: "Accounts", can: "See orders, the statement and invoices; can't place orders" },
} as const;
export type MemberRole = keyof typeof MEMBER_ROLES;

/**
 * Business account the logged-in user belongs to (as owner or team member), with their role.
 */
export async function currentBusiness(): Promise<(BusinessAccount & { memberRole: MemberRole }) | null> {
  const s = await readSession();
  if (!s) return null;
  const owned = await db.businessAccount.findUnique({ where: { userId: s.uid } });
  if (owned) return { ...owned, memberRole: "OWNER" };
  const m = await db.businessMember.findUnique({ where: { userId: s.uid }, include: { business: true } });
  return m ? { ...m.business, memberRole: m.role as MemberRole } : null;
}

export const canOrder = (b: { memberRole: MemberRole }) => b.memberRole !== "ACCOUNTS";

/** Per-unit B2B price: the tier price if set, otherwise retail price less the tier's default discount. */
export function tierUnitPrice(
  v: { pricePaise: number; tierPrices: { tier: string; pricePaise: number }[] },
  tier: Tier,
  settings: StoreSettings,
) {
  const explicit = v.tierPrices.find((t) => t.tier === tier);
  if (explicit) return explicit.pricePaise;
  const pct = settings[TIERS[tier].settingKey];
  return Math.round((v.pricePaise * (100 - pct)) / 100);
}

/** What is still owed on an order: total less money received less GST credit notes (returns, corrections). */
export function orderBalance(o: { totalPaise: number; amountPaidPaise: number; creditNotes?: { totalPaise: number }[] }) {
  const credited = (o.creditNotes ?? []).reduce((s, c) => s + c.totalPaise, 0);
  return Math.max(0, o.totalPaise - o.amountPaidPaise - credited);
}

/** Amount a business owes on credit orders, and how much of that is past due. */
export async function creditPosition(business: Pick<BusinessAccount, "id" | "creditLimitPaise">, client: Pick<typeof db, "order"> = db) {
  const open = await client.order.findMany({
    // Credit orders, and part-advance orders once confirmed (their balance is on terms too).
    where: { businessId: business.id, status: { notIn: ["CANCELLED", "REFUNDED"] }, paymentStatus: { not: "PAID" }, OR: [{ paymentMethod: "CREDIT" }, { paymentMethod: "ADVANCE", status: { not: "PENDING_PAYMENT" } }] },
    select: { totalPaise: true, amountPaidPaise: true, dueDate: true, creditNotes: { select: { totalPaise: true } } },
  });
  const now = new Date();
  const owed = (o: (typeof open)[number]) => orderBalance(o);
  const outstandingPaise = open.reduce((s, o) => s + owed(o), 0);
  const overduePaise = open.filter((o) => o.dueDate && o.dueDate < now).reduce((s, o) => s + owed(o), 0);
  return { outstandingPaise, overduePaise, availablePaise: Math.max(0, business.creditLimitPaise - outstandingPaise) };
}

export type B2BLine = PricedLine & { casePack: number; minCases: number; cases: number; retailPaise: number; /** Bulk discount % applied to this line (0 = none). */ slabPct: number; /** Next bulk slab for this line, if any. */ nextSlab: Slab | null };
export type B2BQuote = Omit<Quote, "lines"> & {
  lines: B2BLine[];
  minOrderPaise: number;
  needsEwayBill: boolean;
  credit: { allowed: boolean; reason: string | null; availablePaise: number; outstandingPaise: number; overduePaise: number; days: number };
};

/**
 * Prices a bulk order for an approved business. Quantities are in units and must be
 * whole cases, at or above the minimum cases per line.
 * `priceOverride` lets an accepted sales quote set its own unit prices.
 */
export async function quoteB2B(
  input: { variantId: string; qty: number }[],
  business: BusinessAccount,
  opts: { priceOverride?: Map<string, number>; freightOverridePaise?: number } = {},
): Promise<B2BQuote> {
  const settings = await getSettings();
  const tier = isTier(business.tier) ? business.tier : "RETAILER";
  const slabs = slabsFrom(settings);
  const merged = new Map<string, number>();
  for (const l of input) {
    const q = Math.max(0, Math.min(100000, Math.floor(Number(l.qty) || 0)));
    if (q > 0 && typeof l.variantId === "string") merged.set(l.variantId, (merged.get(l.variantId) ?? 0) + q);
  }
  const now = new Date();
  const variants = await db.variant.findMany({
    where: { id: { in: [...merged.keys()] }, isActive: true, product: visibleProductWhere() },
    include: { product: true, tierPrices: true, batches: { where: { expiryDate: { gt: now }, qtyOnHand: { gt: 0 } } } },
  });

  const problems: string[] = [];
  const lines: B2BLine[] = [];
  for (const v of variants) {
    const qty = merged.get(v.id)!;
    const available = v.batches.reduce((s, b) => s + b.qtyOnHand, 0);
    const name = `${v.product.name} (${v.label})`;
    if (qty % v.casePack !== 0) problems.push(`${name} is sold in cases of ${v.casePack}`);
    if (qty < v.casePack * v.b2bMinCases) problems.push(`${name}: minimum ${v.b2bMinCases} case${v.b2bMinCases > 1 ? "s" : ""} (${v.casePack * v.b2bMinCases} units)`);
    if (qty > available) problems.push(`${name}: only ${available} units in stock. Request a quote for larger quantities.`);
    // Bulk slab discount on the tier price, by cases of this pack (never on negotiated quote prices).
    const cases = qty / v.casePack;
    const override = opts.priceOverride?.get(v.id);
    const slabPct = override == null ? slabPctFor(Math.floor(cases), slabs) : 0;
    const unit = override ?? slabUnitPaise(tierUnitPrice(v, tier, settings), slabPct);
    lines.push({
      variantId: v.id, productId: v.productId, productSlug: v.product.slug, productName: v.product.name, variantLabel: v.label,
      sku: v.sku, hsnCode: v.product.hsnCode, gstRatePct: v.product.gstRatePct, qty, unitPaise: unit, mrpPaise: v.mrpPaise,
      linePaise: unit * qty, available, imageColor: v.product.imageColor, imageUrl: v.product.imageUrl, netGrams: v.netGrams,
      casePack: v.casePack, minCases: v.b2bMinCases, cases, retailPaise: v.pricePaise,
      slabPct, nextSlab: override == null ? nextSlab(Math.floor(cases), slabs) : null,
    });
  }
  if (variants.length < merged.size) problems.push("Some items are no longer available");

  const subtotalPaise = lines.reduce((s, l) => s + l.linePaise, 0);
  const mrpTotalPaise = lines.reduce((s, l) => s + l.mrpPaise * l.qty, 0);
  if (lines.length && subtotalPaise < settings.b2bMinOrderPaise && !opts.priceOverride) {
    problems.push(`Minimum order value is ₹${(settings.b2bMinOrderPaise / 100).toLocaleString("en-IN")}`);
  }
  const shippingPaise =
    opts.freightOverridePaise ?? (lines.length === 0 || subtotalPaise >= settings.b2bFreeFreightAbovePaise ? 0 : settings.b2bFreightPaise);
  const totalPaise = subtotalPaise + shippingPaise;
  const taxPaise = lines.reduce((s, l) => s + inclusiveTax(l.linePaise, l.gstRatePct), 0) + inclusiveTax(shippingPaise, settings.shippingGstPct);

  const pos = await creditPosition(business);
  let reason: string | null = null;
  if (business.creditDays <= 0 || business.creditLimitPaise <= 0) reason = "Your account is set up for prepaid orders";
  else if (pos.overduePaise > 0) reason = "Please clear overdue invoices to order on credit";
  else if (totalPaise > pos.availablePaise) reason = "This order is above your available credit";

  return {
    lines, subtotalPaise, mrpTotalPaise, discountPaise: 0, coupon: null, couponError: null, shippingPaise, codFeePaise: 0,
    referral: null, subscriptionDiscountPaise: 0, points: { balance: 0, maxRedeemable: 0, redeemed: 0, valuePaise: 0, minRedeem: 0 },
    totalPaise, taxPaise, freeShippingAbovePaise: settings.b2bFreeFreightAbovePaise, codAllowed: false, problems,
    minOrderPaise: settings.b2bMinOrderPaise,
    needsEwayBill: totalPaise > settings.ewayBillAbovePaise,
    credit: { allowed: !reason, reason, ...pos, days: business.creditDays },
  };
}

/** Next quote number, e.g. Q-10001. */
export async function nextQuoteNumber() {
  const row = await db.setting.findUnique({ where: { key: "quoteSeq" } });
  const n = (row ? Number(row.value) : 10000) + 1;
  await db.setting.upsert({ where: { key: "quoteSeq" }, update: { value: String(n) }, create: { key: "quoteSeq", value: String(n) } });
  return `Q-${n}`;
}

export const QUOTE_STATUS: Record<string, string> = {
  REQUESTED: "Waiting for our price",
  SENT: "Ready to review",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  EXPIRED: "Expired",
};

/**
 * For business portal pages: the approved business of the logged-in user, or a redirect.
 * Pages render alongside the portal layout, so each page must check for itself.
 */
export async function requireApprovedBusiness() {
  const b = await currentBusiness();
  if (!b || b.status !== "APPROVED") redirect("/business/register");
  return b;
}
