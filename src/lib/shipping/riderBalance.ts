/**
 * Shares a day's unassigned local deliveries out across riders (pure, tested by src/lib/shipping/riderBalance.test.ts).
 * Orders to the same pincode stay together (one rider covers one area), and each pincode group goes to
 * the rider with the fewest deliveries that day so far, counting what they already have. Biggest groups
 * go first, so the totals come out as even as whole groups allow.
 */
export type BalanceOrder = { id: string; pincode: string };
export type BalanceRider = { id: string };

export function balanceRiders(orders: BalanceOrder[], riders: BalanceRider[], loads: Map<string, number> = new Map()): Map<string, string> {
  const out = new Map<string, string>();
  if (!riders.length || !orders.length) return out;
  const groups = new Map<string, string[]>();
  for (const o of orders) {
    const k = o.pincode.trim() || "?";
    groups.set(k, [...(groups.get(k) ?? []), o.id]);
  }
  const load = new Map(riders.map((r) => [r.id, loads.get(r.id) ?? 0]));
  // Largest groups first; ties by pincode so the result doesn't depend on order arrival.
  const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  for (const [, ids] of sorted) {
    // Least loaded rider; ties go to the earlier rider in the list.
    let best = riders[0].id;
    for (const r of riders) if ((load.get(r.id) ?? 0) < (load.get(best) ?? 0)) best = r.id;
    for (const id of ids) out.set(id, best);
    load.set(best, (load.get(best) ?? 0) + ids.length);
  }
  return out;
}
