import type { Prisma } from "@prisma/client";
import { istStart } from "@/lib/finance/reports";

/** Shared by the stock movements page and its CSV export so both show the same rows. */

export const MOVEMENT_REASON_LABEL: Record<string, string> = {
  RECEIVE: "Received",
  SALE: "Sold / reserved",
  RELEASE: "Released (cancelled)",
  ADJUST: "Adjustment",
  RECALL: "Recall quarantine",
  EXPIRE: "Expired",
  RETURN: "Customer return",
  DAMAGE: "Damaged",
  TRANSFER_OUT: "Transferred out",
  TRANSFER_IN: "Transferred in",
};

export const MOVEMENT_REASON_PILL: Record<string, string> = {
  RECEIVE: "bg-leaf-100 text-leaf-800",
  SALE: "bg-line text-ink",
  RELEASE: "border border-line bg-white text-ink-soft",
  ADJUST: "bg-grain-100 text-grain-700",
  RECALL: "bg-red-100 text-red-800",
  EXPIRE: "bg-red-50 text-red-700",
  RETURN: "bg-leaf-50 text-leaf-700",
  DAMAGE: "bg-red-50 text-red-700",
  TRANSFER_OUT: "bg-sky-100 text-ink",
  TRANSFER_IN: "bg-sky-100 text-ink",
};

/** Orders whose stock is reserved but not yet handed to the courier. */
export const NOT_SHIPPED_STATUSES = ["PENDING_PAYMENT", "COD_CONFIRM", "CONFIRMED", "PACKED"];

export type MovementFilters = { reason?: string; product?: string; from?: string; to?: string };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
const day = (v?: string) => (v && DAY_RE.test(v) && !isNaN(Date.parse(v)) ? v : undefined);

export function parseMovementFilters(sp: Record<string, string | string[] | undefined>): MovementFilters {
  const reason = pick(sp.reason);
  const product = pick(sp.product);
  return {
    reason: reason && reason in MOVEMENT_REASON_LABEL ? reason : undefined,
    product: product && /^[a-z0-9]{10,40}$/i.test(product) ? product : undefined,
    from: day(pick(sp.from)),
    to: day(pick(sp.to)),
  };
}

export function movementsWhere(f: MovementFilters): Prisma.StockMovementWhereInput {
  const where: Prisma.StockMovementWhereInput = {};
  if (f.reason) where.reason = f.reason;
  if (f.product) where.batch = { variant: { productId: f.product } };
  // Indian calendar days; "to" includes the whole day.
  if (f.from || f.to) {
    where.createdAt = {
      ...(f.from ? { gte: istStart(f.from) } : {}),
      ...(f.to ? { lt: new Date(istStart(f.to).getTime() + 86_400_000) } : {}),
    };
  }
  return where;
}

export const movementInclude = {
  batch: { select: { id: true, batchNo: true, variant: { select: { label: true, sku: true, product: { select: { name: true } } } } } },
} satisfies Prisma.StockMovementInclude;

export function filterQuery(f: MovementFilters) {
  return new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();
}
