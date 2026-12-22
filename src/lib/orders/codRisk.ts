import { db } from "@/lib/core/db";
import { getSettings, type StoreSettings } from "@/lib/core/settings";

/**
 * COD risk check and partial COD.
 *
 * Every COD order gets a 0–100 risk score from the customer's history (by account and by delivery
 * phone), the pincode area's return-to-origin rate, and a few gentle address checks. Depending on
 * the store settings a risky order is asked for a small advance online ("partial COD"), and a very
 * risky one is offered online payment only.
 *
 * Partial COD lifecycle: the order starts PENDING_PAYMENT / paymentMethod COD / paymentStatus
 * ADVANCE_DUE. Paying the advance (markPaid) sets codAdvancePaid, codAdvanceRef and
 * amountPaidPaise = advance, paymentStatus COD_DUE and status CONFIRMED. The courier then collects
 * totalPaise − amountPaidPaise (see codBalancePaise).
 */

export const ADVANCE_DUE = "ADVANCE_DUE";

/** Codes stored in Order.riskFlags, with what staff see and the points each adds. */
export const COD_RISK_FLAGS = {
  COD_DISABLED: { label: "COD turned off for this customer", points: 100 },
  CUSTOMER_BLOCKED: { label: "Customer account is blocked", points: 100 },
  PAST_RTO: { label: "Earlier COD parcel refused / returned to origin", points: 45 },
  PAST_RTO_MULTI: { label: "Two or more earlier COD parcels returned to origin", points: 70 },
  CANCELLED_UNCONFIRMED: { label: "Cancelled COD orders before confirming", points: 8 },
  UNCONFIRMED_EXPIRED: { label: "COD orders never confirmed (or advance not paid)", points: 8 },
  NDR_HISTORY: { label: "Several failed delivery attempts before", points: 10 },
  PINCODE_RTO_HIGH: { label: "Area with a high return-to-origin rate", points: 20 },
  PINCODE_RTO_MEDIUM: { label: "Area with an above-average return-to-origin rate", points: 10 },
  FIRST_ORDER_HIGH_VALUE: { label: "First order and high value (over ₹2,000)", points: 20 },
  MANY_RECENT_ORDERS: { label: "Several orders in the last 24 hours from this phone or address", points: 10 },
  ADDRESS_SHORT: { label: "Very short address", points: 10 },
  ADDRESS_REPEATED: { label: "Address looks like filler text (repeated characters)", points: 15 },
  ADDRESS_NO_DETAIL: { label: "Address has no house number or landmark", points: 5 },
  GOOD_HISTORY: { label: "Several orders delivered before with no returns", points: -15 },
} as const;
export type CodRiskFlag = keyof typeof COD_RISK_FLAGS;

export const flagLabel = (code: string) => (COD_RISK_FLAGS as Record<string, { label: string }>)[code]?.label ?? code;
export const parseFlags = (csv: string | null | undefined) => (csv ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** Thresholds (documented here so the admin page can show them). */
export const RISK_RULES = {
  highValuePaise: 200000,
  pincodeMinSample: 10,
  pincodeHighRate: 0.3,
  pincodeMediumRate: 0.15,
  recentWindowMs: 24 * 3600_000,
  staleCodConfirmMs: 48 * 3600_000,
  goodHistoryDelivered: 3,
};

export type CodHistory = {
  codDisabled: boolean;
  codDisabledReason?: string | null;
  blocked: boolean;
  /** COD orders that went to RTO (refused / undeliverable). */
  rtoCount: number;
  /** COD orders cancelled before they were ever confirmed. */
  cancelledUnconfirmed: number;
  /** COD orders left unconfirmed for 48 h+, or whose advance was never paid. */
  expiredUnconfirmed: number;
  /** Failed delivery attempts across past orders. */
  ndrCount: number;
  deliveredCount: number;
  /** Earlier orders that weren't cancelled (any payment method). */
  priorOrders: number;
  /** Orders in the last 24 h from the same phone or same address line + pincode. */
  recentOrders: number;
  pincode: { prefix: string; shipped: number; rto: number } | null;
};

export type CodRiskSettings = Pick<StoreSettings, "partialCodMode" | "partialCodAdvancePaise" | "partialCodAdvancePct" | "codRiskBlockScore" | "codRiskAdvanceScore">;

export type CodRiskResult = {
  score: number;
  flags: CodRiskFlag[];
  /** Each flag with its label and points, for the admin breakdown. */
  reasons: { code: CodRiskFlag; label: string; points: number }[];
  blocked: boolean;
  advanceRequired: boolean;
  /** Advance to pay online when advanceRequired (0 otherwise). */
  advancePaise: number;
};

const LANDMARK = /\b(near|opp|opposite|behind|beside|next to|street|st|road|rd|nagar|colony|layout|lane|cross|main|block|sector|phase|stage|apartment|apts?|flat|floor|house|villa|plot|door|no|temple|church|mosque|school|bus|stand|stop|post|po|village|vill|taluk|dist|district|market|bazaar|bazar|circle|junction|gate|street|salai|veedhi|theru|puram|palayam|pettai|halli|wadi|pur|ganj|chowk|marg|galli|gali|mohalla|sadan|bhavan|towers?|enclave|residency|complex|campus|estate|park)\b/i;

/** Gentle address checks. Only obvious problems are flagged. */
export function addressFlags(a: { line1: string; line2?: string | null }): CodRiskFlag[] {
  const full = `${a.line1 ?? ""} ${a.line2 ?? ""}`.trim();
  const alnum = full.replace(/[^a-z0-9]/gi, "");
  const out: CodRiskFlag[] = [];
  if (full.replace(/\s+/g, " ").length < 10) out.push("ADDRESS_SHORT");
  if (/(.)\1{4,}/i.test(alnum) || (alnum.length >= 6 && new Set(alnum.toLowerCase()).size <= 3) || !/[a-z]/i.test(alnum)) out.push("ADDRESS_REPEATED");
  if (!/\d/.test(full) && !LANDMARK.test(full)) out.push("ADDRESS_NO_DETAIL");
  return out;
}

/** The advance for a partial-COD order: fixed, or the larger of fixed and a % of the total. Whole rupees, below the total. */
export function codAdvanceFor(totalPaise: number, s: Pick<CodRiskSettings, "partialCodAdvancePaise" | "partialCodAdvancePct">) {
  let adv = Math.max(0, s.partialCodAdvancePaise);
  if (s.partialCodAdvancePct > 0) adv = Math.max(adv, Math.round((totalPaise * s.partialCodAdvancePct) / 100));
  adv = Math.ceil(adv / 100) * 100;
  // Always leave something to collect on delivery; an order this small should just be paid online.
  return Math.max(0, Math.min(adv, totalPaise - 100));
}

/** Pure scoring: history + order → score, flags and what to do. */
export function scoreFromHistory(
  h: CodHistory,
  order: { totalPaise: number; address: { line1: string; line2?: string | null } },
  s: CodRiskSettings,
): CodRiskResult {
  const flags: CodRiskFlag[] = [];
  const pts = new Map<CodRiskFlag, number>();
  const add = (f: CodRiskFlag, points: number = COD_RISK_FLAGS[f].points) => {
    flags.push(f);
    pts.set(f, points);
  };

  if (h.codDisabled) add("COD_DISABLED");
  if (h.blocked) add("CUSTOMER_BLOCKED");
  if (h.rtoCount >= 2) add("PAST_RTO_MULTI");
  else if (h.rtoCount === 1) add("PAST_RTO");
  if (h.cancelledUnconfirmed > 0) add("CANCELLED_UNCONFIRMED", Math.min(25, h.cancelledUnconfirmed * 8));
  if (h.expiredUnconfirmed > 0) add("UNCONFIRMED_EXPIRED", Math.min(20, h.expiredUnconfirmed * 8));
  if (h.ndrCount >= 4) add("NDR_HISTORY", 20);
  else if (h.ndrCount >= 2) add("NDR_HISTORY", 10);
  if (h.pincode && h.pincode.shipped >= RISK_RULES.pincodeMinSample) {
    const rate = h.pincode.rto / h.pincode.shipped;
    if (rate >= RISK_RULES.pincodeHighRate) add("PINCODE_RTO_HIGH");
    else if (rate >= RISK_RULES.pincodeMediumRate) add("PINCODE_RTO_MEDIUM");
  }
  if (h.priorOrders === 0 && order.totalPaise > RISK_RULES.highValuePaise) add("FIRST_ORDER_HIGH_VALUE");
  if (h.recentOrders >= 4) add("MANY_RECENT_ORDERS", 25);
  else if (h.recentOrders >= 2) add("MANY_RECENT_ORDERS", 10);
  for (const f of addressFlags(order.address)) add(f);
  if (h.deliveredCount >= RISK_RULES.goodHistoryDelivered && h.rtoCount === 0) add("GOOD_HISTORY");

  const raw = [...pts.values()].reduce((a, b) => a + b, 0);
  const score = Math.max(0, Math.min(100, raw));
  const blocked = h.codDisabled || h.blocked || score >= s.codRiskBlockScore;
  const advanceRequired = !blocked && (s.partialCodMode === 2 || (s.partialCodMode === 1 && score >= s.codRiskAdvanceScore));
  const advancePaise = advanceRequired ? codAdvanceFor(order.totalPaise, s) : 0;
  return {
    score,
    flags,
    reasons: flags.map((code) => ({ code, label: COD_RISK_FLAGS[code].label, points: pts.get(code)! })),
    blocked,
    // An order too small to leave a balance is simply paid online.
    advanceRequired: advanceRequired && advancePaise > 0,
    advancePaise,
  };
}

const SHIPPED_STATUSES = ["SHIPPED", "DELIVERED", "RTO", "RETURN_REQUESTED", "REFUNDED"];

/** RTO rate for a pincode prefix (first 3 digits) over the last 12 months of shipped orders. */
async function pincodeStats(prefix: string) {
  const since = new Date(Date.now() - 365 * 86400_000);
  const where = { shipPincode: { startsWith: prefix }, createdAt: { gte: since } };
  const [shipped, rto] = await Promise.all([
    db.order.count({ where: { ...where, OR: [{ shippedAt: { not: null } }, { status: { in: SHIPPED_STATUSES } }] } }),
    db.order.count({ where: { ...where, OR: [{ status: "RTO" }, { rtoReason: { not: null } }] } }),
  ]);
  return { prefix, shipped, rto };
}

/** Reads what scoring needs from the database. `phone` is the delivery mobile (10 digits). */
export async function loadCodHistory(p: {
  userId?: string | null;
  phone: string;
  pincode?: string | null;
  address?: { line1: string } | null;
  excludeOrderId?: string;
}): Promise<CodHistory> {
  const who = p.userId ? { OR: [{ userId: p.userId }, { shipPhone: p.phone }] } : { shipPhone: p.phone };
  const notThis = p.excludeOrderId ? { id: { not: p.excludeOrderId } } : {};
  const base = { AND: [who, notThis] };
  const cod = { ...base, paymentMethod: "COD" };
  const now = Date.now();

  const [users, rtoCount, cancelledUnconfirmed, expiredAdvance, staleConfirm, ndr, deliveredCount, priorOrders, recentOrders, pincode] = await Promise.all([
    db.user.findMany({
      where: { OR: [...(p.userId ? [{ id: p.userId }] : []), { phone: p.phone }] },
      select: { codDisabled: true, codDisabledReason: true, blocked: true },
    }),
    db.order.count({ where: { ...cod, OR: [{ status: "RTO" }, { rtoReason: { not: null } }] } }),
    db.order.count({ where: { ...cod, status: "CANCELLED", codAdvancePaise: 0, events: { none: { status: "CONFIRMED" } } } }),
    db.order.count({ where: { ...cod, status: "CANCELLED", codAdvancePaise: { gt: 0 }, codAdvancePaid: false } }),
    db.order.count({ where: { ...cod, status: "COD_CONFIRM", createdAt: { lt: new Date(now - RISK_RULES.staleCodConfirmMs) } } }),
    db.order.aggregate({ where: base, _sum: { ndrAttempts: true } }),
    db.order.count({ where: { ...base, status: "DELIVERED" } }),
    db.order.count({ where: { ...base, status: { notIn: ["CANCELLED", "PENDING_PAYMENT"] } } }),
    db.order.count({
      where: {
        ...notThis,
        createdAt: { gte: new Date(now - RISK_RULES.recentWindowMs) },
        OR: [
          { shipPhone: p.phone },
          ...(p.address?.line1 && p.pincode ? [{ shipLine1: p.address.line1.trim(), shipPincode: p.pincode }] : []),
        ],
      },
    }),
    p.pincode && /^\d{6}$/.test(p.pincode) ? pincodeStats(p.pincode.slice(0, 3)) : Promise.resolve(null),
  ]);
  const disabledUser = users.find((u) => u.codDisabled);
  return {
    codDisabled: !!disabledUser,
    codDisabledReason: disabledUser?.codDisabledReason ?? null,
    blocked: users.some((u) => u.blocked),
    rtoCount,
    cancelledUnconfirmed,
    expiredUnconfirmed: expiredAdvance + staleConfirm,
    ndrCount: ndr._sum.ndrAttempts ?? 0,
    deliveredCount,
    priorOrders,
    recentOrders,
    pincode,
  };
}

/** Scores a COD order before it is placed. Always run on the server. */
export async function scoreCod(p: {
  userId?: string | null;
  phone: string;
  pincode: string;
  totalPaise: number;
  address: { line1: string; line2?: string | null };
  settings?: StoreSettings;
  /** Re-scoring an existing order (address change): leave the order itself out of the history. */
  excludeOrderId?: string;
}): Promise<CodRiskResult & { history: CodHistory }> {
  const [history, settings] = await Promise.all([loadCodHistory(p), p.settings ?? getSettings()]);
  return { ...scoreFromHistory(history, { totalPaise: p.totalPaise, address: p.address }, settings), history };
}

/* ---------- Partial-COD money helpers (pure) ---------- */

type MoneyFields = { paymentMethod: string; paymentStatus?: string; totalPaise: number; codAdvancePaise: number; amountPaidPaise?: number; walletPaise?: number };

/** True while a partial-COD order is waiting for its advance. */
export const isAdvanceDue = (o: { paymentMethod: string; paymentStatus: string; codAdvancePaise: number }) =>
  o.paymentMethod === "COD" && o.paymentStatus === ADVANCE_DUE && o.codAdvancePaise > 0;

/** What the payment gateway charges for this order: the advance for partial COD, else the total less any store wallet money used. */
export const gatewayChargePaise = (o: MoneyFields) => (o.paymentMethod === "COD" && o.codAdvancePaise > 0 ? o.codAdvancePaise : Math.max(0, o.totalPaise - (o.walletPaise ?? 0)));

/** Cash the courier collects on delivery (0 for prepaid). Same rule as src/lib/shipping/courier/index.ts. */
export const codBalancePaise = (o: { paymentMethod: string; totalPaise: number; amountPaidPaise: number }) =>
  o.paymentMethod === "COD" ? Math.max(0, o.totalPaise - o.amountPaidPaise) : 0;

/** Customer-facing messages (kind, never accusatory). */
export const COD_MESSAGES = {
  blocked: "Cash on delivery isn't available for this order, so please pay online. UPI, cards and net banking are all accepted, and your order ships the same way.",
  advance: "To keep COD available for everyone, we ask for a small advance on some orders.",
};

/** Pincode areas (first 3 digits) by return-to-origin rate over the last 12 months, for the admin page. */
export async function riskyPincodePrefixes(limit = 15) {
  const since = new Date(Date.now() - 365 * 86400_000);
  const rows = await db.order.findMany({
    where: { createdAt: { gte: since }, OR: [{ shippedAt: { not: null } }, { status: { in: SHIPPED_STATUSES } }] },
    select: { shipPincode: true, status: true, rtoReason: true, paymentMethod: true },
  });
  const by = new Map<string, { prefix: string; shipped: number; rto: number; cod: number }>();
  for (const r of rows) {
    const prefix = r.shipPincode.slice(0, 3);
    const g = by.get(prefix) ?? { prefix, shipped: 0, rto: 0, cod: 0 };
    g.shipped++;
    if (r.status === "RTO" || r.rtoReason) g.rto++;
    if (r.paymentMethod === "COD") g.cod++;
    by.set(prefix, g);
  }
  return [...by.values()]
    .filter((g) => g.rto > 0)
    .map((g) => ({ ...g, rate: g.rto / g.shipped, enoughData: g.shipped >= RISK_RULES.pincodeMinSample }))
    .sort((a, b) => Number(b.enoughData) - Number(a.enoughData) || b.rate - a.rate || b.shipped - a.shipped)
    .slice(0, limit);
}
