import { cache } from "react";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";

/**
 * Honest social proof: only real numbers, never timers or "people viewing".
 *  - "N bought in the last 30 days": distinct paid orders (confirmed or later, not cancelled or
 *    returned-to-origin) containing the product in the last 30 days, shown from 10 orders up.
 *    Counted for all products at once and cached for 10 minutes per server process.
 *  - "Only N left": real sellable stock of the pack shown (1–5), from the card / product data.
 * Both switch off with the socialProofOn store setting.
 */

export const BOUGHT_MIN = 10;
export const LOW_STOCK_MAX = 5;
const TTL_MS = 10 * 60_000;
const COUNTED = ["CONFIRMED", "PACKED", "SHIPPED", "DELIVERED", "RETURN_REQUESTED", "REFUNDED"];

const g = globalThis as unknown as { __boughtCache?: { at: number; map: Map<string, number> } };

async function boughtCounts(): Promise<Map<string, number>> {
  const hit = g.__boughtCache;
  if (hit && Date.now() - hit.at < TTL_MS) return hit.map;
  const since = new Date(Date.now() - 30 * 86_400_000);
  const rows = await db.orderItem.findMany({
    where: { isFreeGift: false, order: { createdAt: { gte: since }, status: { in: COUNTED } } },
    select: { orderId: true, variant: { select: { productId: true } } },
  });
  const sets = new Map<string, Set<string>>();
  for (const r of rows) {
    const s = sets.get(r.variant.productId) ?? new Set<string>();
    s.add(r.orderId);
    sets.set(r.variant.productId, s);
  }
  const map = new Map([...sets].map(([k, v]) => [k, v.size]));
  g.__boughtCache = { at: Date.now(), map };
  return map;
}

/** Per request: whether social proof is on, and the 30-day counts (≥ BOUGHT_MIN only). */
export const socialProof = cache(async () => {
  const on = (await getSettings()).socialProofOn > 0;
  if (!on) return { on, bought: new Map<string, number>() };
  const all = await boughtCounts().catch(() => new Map<string, number>());
  return { on, bought: new Map([...all].filter(([, n]) => n >= BOUGHT_MIN)) };
});

/** Adds "bought in 30 days" to cards and keeps "only N left" (set by toCard) only while social proof is on. */
export async function withProof<C extends { id: string; proof?: { bought30?: number; left?: number } | null }>(cards: C[]): Promise<C[]> {
  const sp = await socialProof();
  return cards.map((c) => ({ ...c, proof: proofFor(sp, c.id, c.proof?.left ?? 0) }));
}

/** The proof fields for a card or product page. */
export function proofFor(sp: { on: boolean; bought: Map<string, number> }, productId: string, stock: number) {
  if (!sp.on) return null;
  const bought30 = sp.bought.get(productId);
  const left = stock > 0 && stock <= LOW_STOCK_MAX ? stock : undefined;
  return bought30 || left ? { ...(bought30 ? { bought30 } : {}), ...(left ? { left } : {}) } : null;
}
