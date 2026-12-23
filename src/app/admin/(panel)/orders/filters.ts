import type { Prisma } from "@prisma/client";
import { ci } from "@/lib/core/db";
import { istStart } from "@/lib/finance/reports";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { PRIORITY_ORDER } from "@/lib/orders/orderTags";

/** Shared by the orders list and its CSV export so both always show the same orders. */

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  ONLINE: "Online",
  COD: "Cash on delivery",
  BANK_TRANSFER: "Bank transfer (B2B)",
  CREDIT: "On credit (B2B)",
  WALLET: "Store wallet",
};
export const CHANNEL_LABEL: Record<string, string> = { RETAIL: "Retail", B2B: "Business (B2B)" };
export const SOURCE_LABEL: Record<string, string> = { WEB: "Website", PHONE: "Phone", WHATSAPP: "WhatsApp", STORE: "Store / walk-in" };

/** Payment states worth listing on their own. */
export const PAY_STATE_LABEL: Record<string, string> = { REFUND_PENDING: "Refund pending" };

export type OrderFilters = {
  status?: string;
  q?: string;
  from?: string;
  to?: string;
  pm?: string;
  /** One of PAY_STATE_LABEL */
  pay?: string;
  channel?: string;
  source?: string;
  /** OrderTag id */
  tag?: string;
  /** "priority": urgent/high first, then oldest. Default: newest first. */
  sort?: string;
};

export const SORT_LABEL: Record<string, string> = { priority: "Priority first" };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/** Reads filters from search params, dropping anything that isn't a known value. */
export function parseFilters(sp: Record<string, string | string[] | undefined>): OrderFilters {
  const status = pick(sp.status);
  const pm = pick(sp.pm);
  const pay = pick(sp.pay);
  const channel = pick(sp.channel);
  const source = pick(sp.source);
  const from = pick(sp.from);
  const to = pick(sp.to);
  const tag = pick(sp.tag);
  const sort = pick(sp.sort);
  return {
    status: status && status in ORDER_STATUS_LABEL ? status : undefined,
    q: pick(sp.q)?.slice(0, 80),
    from: from && DAY_RE.test(from) && !isNaN(Date.parse(from)) ? from : undefined,
    to: to && DAY_RE.test(to) && !isNaN(Date.parse(to)) ? to : undefined,
    pm: pm && pm in PAYMENT_METHOD_LABEL ? pm : undefined,
    pay: pay && pay in PAY_STATE_LABEL ? pay : undefined,
    channel: channel && channel in CHANNEL_LABEL ? channel : undefined,
    source: source && source in SOURCE_LABEL ? source : undefined,
    tag: tag && /^[a-z0-9]{8,40}$/i.test(tag) ? tag : undefined,
    sort: sort && sort in SORT_LABEL ? sort : undefined,
  };
}

/** Prisma filter for everything except status (status chips need counts across all statuses). */
export function baseWhere(f: OrderFilters): Prisma.OrderWhereInput {
  const where: Prisma.OrderWhereInput = {};
  if (f.q) where.OR = [{ number: { contains: f.q.toUpperCase() } }, { shipPhone: { contains: f.q } }, { shipName: ci(f.q) }];
  // Dates are Indian calendar days; "to" includes the whole day.
  if (f.from || f.to) {
    where.createdAt = {
      ...(f.from ? { gte: istStart(f.from) } : {}),
      ...(f.to ? { lt: new Date(istStart(f.to).getTime() + 86_400_000) } : {}),
    };
  }
  if (f.pm) where.paymentMethod = f.pm;
  if (f.pay) where.paymentStatus = f.pay;
  if (f.channel) where.channel = f.channel;
  if (f.source) where.source = f.source;
  if (f.tag) where.tags = { some: { tagId: f.tag } };
  return where;
}

export function ordersWhere(f: OrderFilters): Prisma.OrderWhereInput {
  const where = baseWhere(f);
  if (f.status) where.status = f.status;
  return where;
}

/** Query string for the given filters (with optional overrides), without a leading "?". */
export function filterQuery(f: OrderFilters, extra: Record<string, string | number | undefined> = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, ...extra })) if (v !== undefined && v !== "") p.set(k, String(v));
  return p.toString();
}

/** Sort for the list and its export. */
export function ordersOrderBy(f: OrderFilters): Prisma.OrderOrderByWithRelationInput[] {
  return f.sort === "priority" ? PRIORITY_ORDER : [{ createdAt: "desc" }];
}
