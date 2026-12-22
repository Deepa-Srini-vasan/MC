/**
 * Which courier company takes a parcel (pure rules, no database: tested by src/lib/shipping/courierChoice.test.ts).
 * The provider (Shiprocket, or the test courier in development) lists the couriers that serve the order;
 * the store's rule picks one, after leaving out couriers staff blocked, couriers that don't collect cash on
 * COD orders, and couriers whose returns-to-origin (RTO) rate on our own recent orders is too high.
 * Settings: courierRule, courierMaxRtoPct (Settings page); blocked names: Shipments → Courier choice.
 */
import type { CourierOption } from "@/lib/shipping/courier/types";
import { rupees } from "@/lib/core/money";

export const COURIER_RULES = {
  0: { label: "Courier's recommendation", hint: "Shiprocket's own pick (it weighs price, speed and its ratings)." },
  1: { label: "Cheapest", hint: "Lowest price; if two cost the same, the faster one." },
  2: { label: "Fastest", hint: "Fewest delivery days; if two are equal, the cheaper one." },
  3: { label: "Best value", hint: "The cheapest of the couriers that deliver within one day of the fastest." },
} as const;
export type CourierRule = keyof typeof COURIER_RULES;
export const isCourierRule = (n: number): n is CourierRule => n in COURIER_RULES;

/** Our own record with a courier (orders shipped in the look-back window). */
export type CourierStat = { shipped: number; delivered: number; rto: number; avgDays: number | null };
/** Fewest shipments before an RTO rate counts against a courier (too few is just luck). */
export const MIN_SHIPMENTS_FOR_RTO = 10;
export const STATS_DAYS = 90;

/** Courier names vary in case and spacing between bookings ("Delhivery Surface", "delhivery  surface"). */
export const courierKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

export const rtoPct = (s: CourierStat | undefined) => (s && s.shipped ? (s.rto / s.shipped) * 100 : null);

/** Blocked courier names from the admin text box: one per line or comma separated. */
export function parseBlocked(text: string | null | undefined): string[] {
  return [...new Set((text ?? "").split(/[\n,]/).map((s) => courierKey(s)).filter((s) => s.length >= 2))].slice(0, 30);
}

/** A blocked entry matches any courier whose name contains it ("delhivery" blocks "Delhivery Surface"). */
export const isBlocked = (name: string, blocked: string[]) => blocked.some((b) => courierKey(name).includes(b));

export type ChoiceContext = {
  rule: number;
  cod: boolean;
  blocked: string[];
  stats: Map<string, CourierStat>;
  /** Leave out couriers above this RTO % (with enough shipments). 0 = don't. */
  maxRtoPct: number;
};

export type Choice = {
  /** null = no option at all; let the provider pick (rule 0 with no recommendation, or nothing listed). */
  option: CourierOption | null;
  /** Plain-English reason for the order history, e.g. "Cheapest of 3: ₹42, ~4 days". */
  reason: string;
  skipped: { name: string; why: string }[];
};

const days = (o: CourierOption) => (o.etaDays === null ? "" : `, ~${o.etaDays} day${o.etaDays === 1 ? "" : "s"}`);
const eta = (o: CourierOption) => o.etaDays ?? Number.POSITIVE_INFINITY;
const byPrice = (a: CourierOption, b: CourierOption) => a.ratePaise - b.ratePaise || eta(a) - eta(b) || a.name.localeCompare(b.name);
const bySpeed = (a: CourierOption, b: CourierOption) => eta(a) - eta(b) || a.ratePaise - b.ratePaise || a.name.localeCompare(b.name);

function applyRule(rule: number, list: CourierOption[]): { option: CourierOption | null; label: string } {
  if (!list.length) return { option: null, label: "" };
  switch (rule) {
    case 1: return { option: [...list].sort(byPrice)[0], label: "Cheapest" };
    case 2: return { option: [...list].sort(bySpeed)[0], label: "Fastest" };
    case 3: {
      const fastest = Math.min(...list.map(eta));
      const quick = Number.isFinite(fastest) ? list.filter((o) => eta(o) <= fastest + 1) : list;
      return { option: [...quick].sort(byPrice)[0], label: "Best value" };
    }
    default: {
      const rec = list.find((o) => o.recommended);
      return rec ? { option: rec, label: "Courier's recommendation" } : { option: null, label: "Courier's recommendation" };
    }
  }
}

/** Picks the courier for one parcel and says why. */
export function pickCourier(options: CourierOption[], ctx: ChoiceContext): Choice {
  const skipped: Choice["skipped"] = [];
  const usable = options.filter((o) => {
    if (ctx.cod && !o.cod) { skipped.push({ name: o.name, why: "doesn't collect cash on delivery" }); return false; }
    if (isBlocked(o.name, ctx.blocked)) { skipped.push({ name: o.name, why: "blocked by you" }); return false; }
    const s = ctx.stats.get(courierKey(o.name));
    const r = rtoPct(s);
    if (ctx.maxRtoPct > 0 && s && s.shipped >= MIN_SHIPMENTS_FOR_RTO && r !== null && r > ctx.maxRtoPct) {
      skipped.push({ name: o.name, why: `${Math.round(r)}% of our parcels came back (limit ${ctx.maxRtoPct}%)` });
      return false;
    }
    return true;
  });

  const picked = applyRule(ctx.rule, usable);
  if (picked.option) {
    return { option: picked.option, reason: `${picked.label} of ${usable.length}: ${rupees(picked.option.ratePaise)}${days(picked.option)}`, skipped };
  }
  if (usable.length) {
    // Rule 0 and nothing filtered and no option marked as recommended: let the courier company pick, as before.
    if (!skipped.length && !options.some((x) => x.recommended)) return { option: null, reason: "Courier's recommendation", skipped };
    // Its pick was left out (blocked, no COD, RTO limit): the cheapest usable one rather than one we filtered out.
    const o = [...usable].sort(byPrice)[0];
    const pickLeftOut = options.some((x) => x.recommended) && !usable.some((x) => x.recommended);
    return { option: o, reason: `${pickLeftOut ? "The courier's own pick was left out, so the cheapest" : "Cheapest"} of ${usable.length}: ${rupees(o.ratePaise)}${days(o)}`, skipped };
  }
  // Everything was filtered out. COD support is a hard limit; blocks and RTO limits give way so the parcel still ships.
  const fallbackPool = options.filter((o) => !ctx.cod || o.cod);
  const fb = applyRule(ctx.rule, fallbackPool).option ?? [...fallbackPool].sort(byPrice)[0] ?? null;
  if (!fb) return { option: null, reason: options.length ? "No courier collects cash on delivery for this pincode" : "No courier options were listed; the courier company picks", skipped };
  return { option: fb, reason: `Every courier was left out by your blocks or RTO limit, so ${fb.name} was used anyway: ${rupees(fb.ratePaise)}${days(fb)}`, skipped };
}
