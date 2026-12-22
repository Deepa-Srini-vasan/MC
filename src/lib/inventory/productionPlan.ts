/**
 * Production batch planning (pure; tested by src/lib/inventory/productionPlan.test.ts). For each pack size:
 *   rate      = units sold per day over the look-back window
 *   sellable  = units on hand that will sell before they expire (oldest-expiry first at that rate)
 *   cover     = days the sellable stock lasts
 *   suggested = enough to last lead time + target cover, less stock and runs already planned,
 *               capped so a new batch sells within half its shelf life, rounded up to whole cases.
 * Settings: productionSalesDays, productionLeadDays, productionCoverDays (Admin → Settings).
 */

export type PlanInput = {
  sold: number;
  /** Batches on hand: units and days until expiry. */
  batches: { qty: number; daysLeft: number }[];
  /** Units in production runs not finished yet. */
  planned: number;
  shelfLifeDays: number;
  /** Round suggestions up to this many units (units per case). */
  casePack: number;
};
export type PlanSettings = { salesDays: number; leadDays: number; coverDays: number };
export type PlanStatus = "urgent" | "low" | "ok" | "no_sales";
export type PlanRow = {
  ratePerDay: number; onHand: number; sellable: number; atRisk: number; coverDays: number | null;
  suggested: number; status: PlanStatus;
};

/** Units that sell before expiry, selling oldest-expiry first at `rate` a day. */
export function sellableBeforeExpiry(batches: PlanInput["batches"], rate: number): number {
  if (rate <= 0) return 0;
  let day = 0; // days of sales already used up by earlier batches
  let sellable = 0;
  for (const b of [...batches].filter((x) => x.qty > 0).sort((a, b) => a.daysLeft - b.daysLeft)) {
    const room = Math.max(0, b.daysLeft - day) * rate; // units this batch can sell before it expires
    const sold = Math.min(b.qty, Math.floor(room));
    sellable += sold;
    day += sold / rate;
  }
  return sellable;
}

const roundUp = (n: number, step: number) => (n <= 0 ? 0 : Math.ceil(n / Math.max(1, step)) * Math.max(1, step));

export function planVariant(i: PlanInput, s: PlanSettings): PlanRow {
  const onHand = i.batches.reduce((t, b) => t + Math.max(0, b.qty), 0);
  const rate = s.salesDays > 0 ? Math.max(0, i.sold) / s.salesDays : 0;
  if (rate === 0) return { ratePerDay: 0, onHand, sellable: 0, atRisk: onHand, coverDays: null, suggested: 0, status: "no_sales" };
  const sellable = sellableBeforeExpiry(i.batches, rate);
  const coverDays = sellable / rate;
  const target = Math.ceil(rate * (s.leadDays + s.coverDays));
  const need = target - sellable - Math.max(0, i.planned);
  // A batch should sell within half its shelf life (shops and customers want fresh stock).
  const cap = Math.floor(rate * (i.shelfLifeDays / 2)) - Math.max(0, i.planned);
  const raw = Math.max(0, Math.min(need, cap));
  const suggested = raw > 0 ? roundUp(raw, i.casePack) : 0;
  const status: PlanStatus = coverDays < s.leadDays ? "urgent" : coverDays < s.leadDays + s.coverDays / 2 ? "low" : "ok";
  return { ratePerDay: rate, onHand, sellable, atRisk: onHand - sellable, coverDays, suggested, status };
}

/** Default batch number for a production run line, e.g. P0007-261207. */
export function defaultBatchNo(runNumber: string, mfg: Date): string {
  const d = mfg.toISOString().slice(2, 10).replace(/-/g, "");
  return `${runNumber.replace(/^PR-/, "P")}-${d}`;
}

export const addDaysUtc = (d: Date, days: number) => new Date(+d + days * 86_400_000);
