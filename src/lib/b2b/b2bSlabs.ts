/**
 * Bulk (slab) discounts for business orders (QA-022): the more cases of one pack on an order, the bigger the
 * discount on that line's tier price. Three slabs from Settings; a slab with 0% is off. Negotiated quote prices
 * are never slab-discounted (the quote already is the deal).
 */
export type Slab = { minCases: number; pct: number };

export function slabsFrom(s: { b2bSlab1Cases: number; b2bSlab1Pct: number; b2bSlab2Cases: number; b2bSlab2Pct: number; b2bSlab3Cases: number; b2bSlab3Pct: number }): Slab[] {
  return [
    { minCases: s.b2bSlab1Cases, pct: s.b2bSlab1Pct },
    { minCases: s.b2bSlab2Cases, pct: s.b2bSlab2Pct },
    { minCases: s.b2bSlab3Cases, pct: s.b2bSlab3Pct },
  ]
    .filter((x) => x.minCases > 0 && x.pct > 0 && x.pct < 50)
    .sort((a, b) => a.minCases - b.minCases);
}

/** The discount % for this many cases (0 below the first slab). */
export const slabPctFor = (cases: number, slabs: Slab[]) => slabs.filter((s) => cases >= s.minCases).reduce((m, s) => Math.max(m, s.pct), 0);

/** The next slab above this many cases, to show "Order 4 more cases for 4% off". */
export const nextSlab = (cases: number, slabs: Slab[]) => slabs.find((s) => s.minCases > cases && s.pct > slabPctFor(cases, slabs)) ?? null;

export const slabUnitPaise = (unitPaise: number, pct: number) => (pct > 0 ? Math.round((unitPaise * (100 - pct)) / 100) : unitPaise);
