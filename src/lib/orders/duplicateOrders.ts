/**
 * Duplicate order detection: pure rules (no database), tested by src/lib/orders/duplicateOrders.test.ts.
 *
 * Two orders look like duplicates when they come from the same customer (or the same delivery phone
 * and pincode), the earlier one is not cancelled and was placed within the window, and the items are
 * substantially the same: at least DUP_LINE_SHARE of the lines (counted on the larger order) are the
 * same pack with a quantity within ±DUP_QTY_TOLERANCE. Free gifts are ignored. An identical basket
 * always matches; "same packs, one more of something" matches; a basket that only shares one of
 * several lines doesn't.
 */

export const DUP_QTY_TOLERANCE = 1;
export const DUP_LINE_SHARE = 0.8;

export type DupLine = { variantId: string; qty: number; isFreeGift?: boolean };

export type DupOrder = {
  id: string;
  number: string;
  userId: string;
  shipPhone: string;
  shipPincode: string;
  status: string;
  paymentMethod?: string;
  paymentStatus?: string;
  createdAt: Date;
  lines: DupLine[];
};

/**
 * An online (or partial-COD advance) order nobody has paid for yet: it cancels itself after 30 minutes,
 * and "payment failed, so I ordered again with COD" is the usual story, so it never counts as the original.
 */
export const unpaidAttempt = (o: Pick<DupOrder, "status" | "paymentMethod" | "paymentStatus">) =>
  o.status === "PENDING_PAYMENT" && ((o.paymentMethod === "ONLINE" && o.paymentStatus === "PENDING") || o.paymentStatus === "ADVANCE_DUE");

/** Orders that can be "the earlier order" of a duplicate. */
export const countsAsEarlier = (o: Pick<DupOrder, "status" | "paymentMethod" | "paymentStatus">) => o.status !== "CANCELLED" && !unpaidAttempt(o);

/** Quantity per pack, free gifts left out (they follow from offers, not from what the customer picked). */
export function basket(lines: DupLine[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lines) {
    if (l.isFreeGift || l.qty <= 0) continue;
    m.set(l.variantId, (m.get(l.variantId) ?? 0) + l.qty);
  }
  return m;
}

/** Share (0–1) of lines that match (same pack, quantity within ±1), counted on the larger basket. */
export function basketOverlap(a: DupLine[], b: DupLine[]): number {
  const A = basket(a);
  const B = basket(b);
  const size = Math.max(A.size, B.size);
  if (size === 0) return 0;
  let same = 0;
  for (const [v, q] of A) {
    const r = B.get(v);
    if (r !== undefined && Math.abs(r - q) <= DUP_QTY_TOLERANCE) same++;
  }
  return same / size;
}

export const similarBaskets = (a: DupLine[], b: DupLine[]) => basketOverlap(a, b) >= DUP_LINE_SHARE;

/** Same customer account, or the same delivery phone + pincode (a second account, or staff entering it again). */
export const sameBuyer = (a: Pick<DupOrder, "userId" | "shipPhone" | "shipPincode">, b: Pick<DupOrder, "userId" | "shipPhone" | "shipPincode">) =>
  a.userId === b.userId || (a.shipPhone === b.shipPhone && a.shipPincode === b.shipPincode);

/**
 * The most recent earlier order that `order` duplicates, or null. Candidates may include anything
 * (the caller can over-fetch); cancelled ones, unpaid online attempts, the order itself, later orders
 * and orders outside the window are skipped here.
 */
export function findDuplicate<T extends DupOrder>(order: DupOrder, candidates: T[], windowMs: number): T | null {
  if (windowMs <= 0) return null;
  const from = order.createdAt.getTime() - windowMs;
  const hits = candidates.filter(
    (c) =>
      c.id !== order.id &&
      countsAsEarlier(c) &&
      c.createdAt.getTime() <= order.createdAt.getTime() &&
      c.createdAt.getTime() >= from &&
      sameBuyer(order, c) &&
      similarBaskets(order.lines, c.lines),
  );
  hits.sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
  return hits[0] ?? null;
}

/** Window for the customer's own "you just placed a similar order" warning at checkout. */
export const CHECKOUT_WARN_MS = 10 * 60_000;
