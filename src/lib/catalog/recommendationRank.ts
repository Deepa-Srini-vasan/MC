/**
 * Pure ranking for "Frequently bought together" and cart suggestions (no database; tested by
 * recommendations.test.ts). The data loading and caching live in src/lib/catalog/recommendations.ts.
 */

/** Orders below this many shared orders are too thin to call "frequently bought together". */
export const MIN_CO_ORDERS = 2;

/**
 * Co-purchase counts: for each product, the other products that were in the same orders and in
 * how many orders. Each order counts once per pair, whatever the quantities. Keeps the top `keep`
 * per product (most orders first, ties by product id so results are stable).
 */
export function coOccurrence(orders: Iterable<Iterable<string>>, keep = 12): Record<string, [string, number][]> {
  const counts = new Map<string, Map<string, number>>();
  for (const order of orders) {
    const ids = [...new Set(order)];
    if (ids.length < 2) continue;
    for (const a of ids) {
      let row = counts.get(a);
      if (!row) counts.set(a, (row = new Map()));
      for (const b of ids) if (a !== b) row.set(b, (row.get(b) ?? 0) + 1);
    }
  }
  const out: Record<string, [string, number][]> = {};
  for (const [id, row] of counts) out[id] = [...row].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, keep);
  return out;
}

export type RecSource = "co" | "pick" | "fallback";
export type Ranked = { id: string; source: RecSource; n: number };

export type RankInput = {
  /** Products to recommend for: one on a product page, every product in the cart for the cart. */
  base: string[];
  co: Record<string, [string, number][]>;
  /** Staff picks per product, in the staff's order. */
  picks: Record<string, string[]>;
  /** Products whose staff want only their own picks recommended. */
  picksOnly: Set<string>;
  /** Fallback candidates, best first (e.g. same-category best-sellers). Used only if some base product allows computed ones. */
  fallback: string[];
  /** Only these can be recommended (visible, in stock, not combos). Leave out to allow anything. */
  eligible?: Set<string>;
  /** Never recommend these (the base products are always excluded too). */
  exclude?: Iterable<string>;
  limit: number;
  minCo?: number;
};

/**
 * Order: products bought together most often (summed over the base products), then staff picks,
 * then the fallback list. A base product marked "only my picks" contributes only its picks; if
 * every base product is marked that way, nothing computed is added at all.
 */
export function rankRecommendations(input: RankInput): Ranked[] {
  const { base, co, picks, picksOnly, fallback, eligible, limit } = input;
  const minCo = input.minCo ?? MIN_CO_ORDERS;
  const skip = new Set([...base, ...(input.exclude ?? [])]);
  const ok = (id: string) => !skip.has(id) && (!eligible || eligible.has(id));
  const out: Ranked[] = [];
  const taken = new Set<string>();
  const push = (id: string, source: RecSource, n = 0) => {
    if (out.length >= limit || taken.has(id) || !ok(id)) return;
    taken.add(id);
    out.push({ id, source, n });
  };

  const computed = base.filter((b) => !picksOnly.has(b));
  const allPicksOnly = base.length > 0 && computed.length === 0;

  if (!allPicksOnly) {
    const sum = new Map<string, number>();
    for (const b of computed) for (const [id, n] of co[b] ?? []) sum.set(id, (sum.get(id) ?? 0) + n);
    const sorted = [...sum].filter(([, n]) => n >= minCo).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
    for (const [id, n] of sorted) push(id, "co", n);
  }
  // Staff picks: round-robin over the base products so one product's picks don't crowd out the rest.
  const lists = base.map((b) => picks[b] ?? []);
  for (let i = 0; i < 4 && out.length < limit; i++) for (const l of lists) if (l[i]) push(l[i], "pick");
  if (!allPicksOnly) for (const id of fallback) push(id, "fallback");
  return out;
}

/**
 * Fallback order: products in the given categories first, then everything else; within each,
 * best-seller flag first, then most orders in the window, then id.
 */
export function fallbackOrder(
  products: Record<string, { c: string; b: boolean }>,
  sold: Record<string, number>,
  categories: Set<string>,
  limit = 10,
): string[] {
  const score = (id: string) => [categories.has(products[id].c) ? 1 : 0, products[id].b ? 1 : 0, sold[id] ?? 0] as const;
  return Object.keys(products)
    .sort((x, y) => {
      const a = score(x), b = score(y);
      return b[0] - a[0] || b[1] - a[1] || b[2] - a[2] || (x < y ? -1 : 1);
    })
    .slice(0, limit);
}
