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
  /** A key of SORT_LABEL: "priority" (urgent/high first, then oldest) or "<column>_asc" / "<column>_desc". Default: newest first. */
  sort?: string;
};

/** Orders table columns that sort from their heading. `first` is the direction of the first click. */
export const SORT_COLUMNS = {
  number: { first: "asc", asc: "Order number, low to high", desc: "Order number, high to low", by: (d) => [{ number: d }] },
  date: { first: "desc", asc: "Oldest first", desc: "Newest first", by: (d) => [{ createdAt: d }] },
  customer: { first: "asc", asc: "Customer, A to Z", desc: "Customer, Z to A", by: (d) => [{ shipName: d }] },
  items: { first: "desc", asc: "Fewest products first", desc: "Most products first", by: (d) => [{ items: { _count: d } }] },
  payment: { first: "asc", asc: "Payment, A to Z", desc: "Payment, Z to A", by: (d) => [{ paymentMethod: d }, { paymentStatus: d }] },
  source: { first: "asc", asc: "Source, A to Z", desc: "Source, Z to A", by: (d) => [{ source: d }] },
  status: { first: "asc", asc: "Status, A to Z", desc: "Status, Z to A", by: (d) => [{ status: d }] },
  total: { first: "desc", asc: "Total, low to high", desc: "Total, high to low", by: (d) => [{ totalPaise: d }] },
} as const satisfies Record<string, { first: Dir; asc: string; desc: string; by: (d: Dir) => Prisma.OrderOrderByWithRelationInput[] }>;
type Dir = "asc" | "desc";
export type SortColumn = keyof typeof SORT_COLUMNS;

/** Newest first is the default, so it has no key of its own ("date_desc" reads as no sort). */
const DEFAULT_SORT = "date_desc";
export const SORT_LABEL: Record<string, string> = {
  priority: "Priority first",
  ...Object.fromEntries(Object.entries(SORT_COLUMNS).flatMap(([k, c]) => [[`${k}_asc`, c.asc], [`${k}_desc`, c.desc]]).filter(([k]) => k !== DEFAULT_SORT)),
};

/** The column and direction the list is sorted by now, or null for "Priority first". */
export function currentSort(f: OrderFilters): { column: SortColumn; dir: Dir } | null {
  if (f.sort === "priority") return null;
  const [column, dir] = (f.sort ?? DEFAULT_SORT).split("_") as [SortColumn, Dir];
  return { column, dir };
}

/** The sort a click on a column heading asks for: its first direction, or the other one when it is already sorted. */
export function nextSort(f: OrderFilters, column: SortColumn): string | undefined {
  const now = currentSort(f);
  const dir = now?.column === column ? (now.dir === "asc" ? "desc" : "asc") : SORT_COLUMNS[column].first;
  const key = `${column}_${dir}`;
  return key === DEFAULT_SORT ? undefined : key;
}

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
    sort: sort && Object.hasOwn(SORT_LABEL, sort) ? sort : undefined,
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
  const s = currentSort(f);
  if (!s) return PRIORITY_ORDER;
  // Equal values are listed newest first; the id keeps pages from repeating or skipping an order.
  return [...SORT_COLUMNS[s.column].by(s.dir), ...(s.column === "date" ? [] : [{ createdAt: "desc" as const }]), { id: "asc" }];
}
