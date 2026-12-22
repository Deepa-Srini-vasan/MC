/**
 * Shared by the address forms (checkout, address book, staff new-order): what GET /api/pincode returns
 * in `place` (src/lib/shipping/pincodeDirectory.ts) and how it pre-fills the fields.
 */
export type PincodePlace = { pincode: string; city: string | null; district: string | null; state: string | null; areas: string[]; source: "directory" | "guess" | "none" };

/** "Townville, Namakkal district, Tamil Nadu" style label (district only when it differs from the town). */
export function placeLabel(p: PincodePlace | null | undefined) {
  if (!p || p.source === "none") return "";
  return [p.city, p.district && p.district !== p.city ? p.district : null, p.state].filter(Boolean).join(", ");
}

/**
 * New city/state values from a pincode's place. The state always follows the pincode (when it's one of
 * the form's states); the city is filled only when empty or still a value we filled earlier, so nothing
 * the person typed is overwritten. `filled` remembers the cities we filled. It may be called twice for
 * one update (React runs state updaters twice in development), so it only ever adds to `filled` and
 * gives the same answer both times.
 */
export function fillFromPlace(cur: { city: string; state: string }, p: PincodePlace | null | undefined, states: string[], filled: Set<string>) {
  if (!p || p.source === "none") return cur;
  const next = { ...cur };
  if (p.state && states.includes(p.state)) next.state = p.state;
  const city = p.city ?? "";
  if (city && (!cur.city.trim() || filled.has(cur.city))) {
    next.city = city;
    filled.add(city);
  }
  return next;
}
