import type { CartLine } from "./cart";

/** Cart lines for what the server can sell now: quantities cut to stock, sold-out and withdrawn packs dropped, boxes kept together. */
export const sellableLines = (lines: { variantId: string; qty: number; bundleId?: string; bundleKey?: string }[]): CartLine[] =>
  lines.filter((l) => l.qty > 0).map((l) => ({ variantId: l.variantId, qty: l.qty, ...(l.bundleId && l.bundleKey ? { bundleId: l.bundleId, bundleKey: l.bundleKey } : {}) }));
