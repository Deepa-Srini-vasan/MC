/**
 * Warehouse and stock-transfer rules. Pure: no database, so they can be unit tested.
 *
 * Every batch sits in one warehouse. Customers see the total across all warehouses; an order takes
 * its stock first from the warehouses that serve the delivery state, then from the rest by their
 * order, and within a warehouse from the batch that expires first (FEFO).
 */

export const MAIN_WAREHOUSE_ID = "main";

export const TRANSFER_STATUS = {
  DRAFT: { label: "Draft", cls: "bg-line text-ink-soft" },
  IN_TRANSIT: { label: "In transit", cls: "bg-grain-100 text-grain-700" },
  RECEIVED: { label: "Received", cls: "bg-leaf-100 text-leaf-800" },
  CANCELLED: { label: "Cancelled", cls: "border border-line bg-white text-ink-soft" },
} as const;
export type TransferStatus = keyof typeof TRANSFER_STATUS;
export const isTransferStatus = (s: string): s is TransferStatus => s in TRANSFER_STATUS;

export const WH_LIMITS = { name: 60, address: 200, city: 60, note: 300, lines: 50, qty: 100000 };

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** "Tamil Nadu, Kerala" → ["Tamil Nadu", "Kerala"], de-duplicated, blanks dropped. */
export function parseStates(raw: string | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of (raw ?? "").split(/[,\n]/)) {
    const s = part.trim().replace(/\s+/g, " ");
    if (s && !seen.has(norm(s))) { seen.add(norm(s)); out.push(s); }
  }
  return out;
}

export function codeProblem(code: string): string | null {
  if (!/^[A-Z0-9]{2,8}$/.test(code)) return "Code must be 2 to 8 capital letters or digits, like CHN or BLR2";
  return null;
}

type WhForRank = { id: string; states: string | null; sortOrder: number; isActive: boolean; code?: string };

/**
 * Picking order of warehouses for an order to `state`: active warehouses serving the state first,
 * then the other active ones, then inactive ones (which normally hold no stock). Ties by sortOrder, then code.
 */
export function warehouseRank(warehouses: WhForRank[], state: string | null | undefined): Map<string, number> {
  const target = state ? norm(state) : "";
  const tier = (w: WhForRank) => (!w.isActive ? 2 : target && parseStates(w.states).some((s) => norm(s) === target) ? 0 : 1);
  const sorted = [...warehouses].sort((a, b) => tier(a) - tier(b) || a.sortOrder - b.sortOrder || (a.code ?? a.id).localeCompare(b.code ?? b.id));
  return new Map(sorted.map((w, i) => [w.id, i]));
}

/** Batches in picking order: by warehouse rank (unknown warehouses last), then earliest expiry. */
export function pickingOrder<T extends { warehouseId: string; expiryDate: Date }>(batches: T[], rank?: Map<string, number>): T[] {
  const r = (id: string) => rank?.get(id) ?? Number.MAX_SAFE_INTEGER;
  return [...batches].sort((a, b) => (rank ? r(a.warehouseId) - r(b.warehouseId) : 0) || +a.expiryDate - +b.expiryDate);
}

/** Units per warehouse code for an order's allocations, most first: "CHN 4 · MAIN 1". */
export function shipsFromLabel(allocs: { code: string; qty: number }[]): string {
  const by = new Map<string, number>();
  for (const a of allocs) by.set(a.code, (by.get(a.code) ?? 0) + a.qty);
  return [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c, q]) => `${c} ${q}`).join(" · ");
}

export type TransferLine = { batchId: string; qty: number };
export type SourceBatch = { id: string; warehouseId: string; qtyOnHand: number; recalledAt: Date | null; expiryDate: Date; batchNo: string };

/** Problems with a transfer before it is saved or dispatched; empty when it can go. */
export function transferProblems(fromId: string, toId: string, lines: TransferLine[], batches: SourceBatch[], now = new Date()): string[] {
  const out: string[] = [];
  if (!fromId || !toId) out.push("Choose both warehouses");
  else if (fromId === toId) out.push("Choose two different warehouses");
  if (lines.length === 0) out.push("Add at least one batch to move");
  if (lines.length > WH_LIMITS.lines) out.push(`At most ${WH_LIMITS.lines} batches per transfer`);
  const byId = new Map(batches.map((b) => [b.id, b]));
  const seen = new Set<string>();
  for (const l of lines) {
    const b = byId.get(l.batchId);
    if (!b) { out.push("A batch on this transfer no longer exists"); continue; }
    if (seen.has(l.batchId)) { out.push(`Batch ${b.batchNo} is listed twice`); continue; }
    seen.add(l.batchId);
    if (b.warehouseId !== fromId) out.push(`Batch ${b.batchNo} is not in the sending warehouse`);
    if (!Number.isInteger(l.qty) || l.qty <= 0 || l.qty > WH_LIMITS.qty) out.push(`Enter a whole number of units for batch ${b.batchNo}`);
    else if (l.qty > b.qtyOnHand) out.push(`Batch ${b.batchNo} has only ${b.qtyOnHand} on hand`);
    if (b.recalledAt) out.push(`Batch ${b.batchNo} is recalled and can't be moved`);
    else if (b.expiryDate <= now) out.push(`Batch ${b.batchNo} has expired`);
  }
  return out;
}

/** Received count for one line: blank means all of it; never more than was sent. */
export function receivedQty(raw: string | null | undefined, sent: number): number | null {
  const t = (raw ?? "").trim();
  if (t === "") return sent;
  const n = Number(t);
  return Number.isInteger(n) && n >= 0 && n <= sent ? n : null;
}

export const transferNumber = (n: number) => `TR-${n}`;
export const nextTransferSeq = (last: string | null | undefined) => {
  const m = last?.match(/^TR-(\d+)$/);
  return m ? Number(m[1]) + 1 : 1001;
};
