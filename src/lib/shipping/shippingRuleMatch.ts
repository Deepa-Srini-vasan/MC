/**
 * Location-based shipping rules: pure matching (no database, so admin forms and tests can use it;
 * tested by src/lib/shipping/shippingRules.test.ts). The database side is src/lib/shipping/shippingRules.ts.
 *
 * A rule lists pincode prefixes (1–6 digits: "79" = every pincode starting 79, "682001" = one pincode)
 * or states. For one address the most specific active rule wins: the longest matching pincode prefix,
 * then a state rule. Ties go to the cheaper fee, then the older rule. No match = the store's usual fee.
 */
import { INDIAN_STATES } from "@/lib/core/indianStates";

export type ShippingRuleKind = "PINCODE" | "STATE";
export type RuleLike = { id: string; name: string; kind: string; matches: string; feePaise: number; freeAbovePaise: number | null; codOff: boolean; noDelivery?: boolean; active: boolean; createdAt?: Date; expressFeePaise?: number | null; expressEtaDays?: number | null };

export const RULE_LIMITS = { nameMax: 60, maxEntries: 300, maxRules: 100, maxFeePaise: 100_000 } as const;

/** Cleans what staff typed: one entry per line or comma. Returns the entries or what's wrong. */
export function parseMatches(kind: ShippingRuleKind, text: string): { ok: true; entries: string[] } | { ok: false; error: string } {
  const raw = text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
  if (!raw.length) return { ok: false, error: kind === "PINCODE" ? "Enter at least one pincode or pincode start, e.g. 79." : "Choose at least one state." };
  if (raw.length > RULE_LIMITS.maxEntries) return { ok: false, error: `At most ${RULE_LIMITS.maxEntries} entries per rule.` };
  const out: string[] = [];
  for (const r of raw) {
    if (kind === "PINCODE") {
      const p = r.replace(/\s+/g, "");
      if (!/^[1-9]\d{0,5}$/.test(p)) return { ok: false, error: `“${r}” isn't a pincode or the start of one (1–6 digits, not starting with 0).` };
      out.push(p);
    } else {
      const st = INDIAN_STATES.find((s) => s.toLowerCase() === r.toLowerCase());
      if (!st) return { ok: false, error: `“${r}” isn't a state or union territory name.` };
      out.push(st);
    }
  }
  return { ok: true, entries: [...new Set(out)] };
}

export const entriesOf = (r: Pick<RuleLike, "matches">) => r.matches.split("\n").map((s) => s.trim()).filter(Boolean);

/** How specific a rule is for this address: prefix length (1–6) for pincode rules, 0.5 for a state, -1 = no match. */
export function specificity(r: RuleLike, pincode: string, state: string | null | undefined): number {
  if (!r.active) return -1;
  if (r.kind === "PINCODE") {
    if (!/^\d{6}$/.test(pincode)) return -1;
    return Math.max(-1, ...entriesOf(r).filter((p) => pincode.startsWith(p)).map((p) => p.length));
  }
  if (r.kind === "STATE" && state) return entriesOf(r).some((s) => s.toLowerCase() === state.trim().toLowerCase()) ? 0.5 : -1;
  return -1;
}

/** The rule for an address, or null for the store's usual fee. */
export function pickRule<R extends RuleLike>(rules: R[], pincode: string, state?: string | null): R | null {
  let best: R | null = null;
  let bestScore = -1;
  for (const r of rules) {
    const sc = specificity(r, pincode, state);
    if (sc < 0) continue;
    const better = sc > bestScore
      || (sc === bestScore && best && (r.feePaise < best.feePaise || (r.feePaise === best.feePaise && +(r.createdAt ?? 0) < +(best.createdAt ?? 0))));
    if (!best || better) { best = r; bestScore = sc; }
  }
  return best;
}

/**
 * Delivery fee by parcel weight (questionnaire 9.4: "by weight" and "by zone"). The base fee (the store's, or a
 * location rule's) covers the first slab; each further slab, or part of one, adds perSlabPaise.
 * perSlabPaise 0 or slabGrams 0 = a flat fee, whatever the weight.
 */
export function weightedFee(baseFeePaise: number, parcelGrams: number, slab: { slabGrams: number; perSlabPaise: number }): number {
  const base = Math.max(0, baseFeePaise);
  if (!(slab.slabGrams > 0 && slab.perSlabPaise > 0) || !(parcelGrams > 0)) return base;
  const extraSlabs = Math.max(0, Math.ceil(parcelGrams / slab.slabGrams) - 1);
  return base + extraSlabs * slab.perSlabPaise;
}

/** Express delivery offered for an address: an extra fee on top of the usual delivery charge, and its delivery days. */
export type ExpressOption = { feePaise: number; etaDays: number | null };
export type ShippingTerms = { feePaise: number; freeAbovePaise: number; codOff: boolean; ruleName: string | null; express: ExpressOption | null };

/** Fee, free-delivery threshold and COD for an address, from its rule or the store defaults. */
export function shippingTerms(rule: RuleLike | null, defaults: { feePaise: number; freeAbovePaise: number }): ShippingTerms {
  if (!rule) return { ...defaults, codOff: false, ruleName: null, express: null };
  return {
    feePaise: Math.max(0, rule.feePaise),
    freeAbovePaise: rule.freeAbovePaise === null ? defaults.freeAbovePaise : Math.max(0, rule.freeAbovePaise),
    codOff: rule.codOff,
    ruleName: rule.name,
    express: rule.expressFeePaise != null && rule.expressFeePaise >= 0 ? { feePaise: rule.expressFeePaise, etaDays: rule.expressEtaDays ?? null } : null,
  };
}
