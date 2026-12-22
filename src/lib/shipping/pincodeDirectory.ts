import { db } from "@/lib/core/db";
import { regionForPincode } from "@/lib/shipping/pincodeRegion";
import { placeFromRows, type PincodePlace } from "@/lib/shipping/pincodeDirectoryParse";

export type { PincodePlace } from "@/lib/shipping/pincodeDirectoryParse";

/**
 * City, state and area suggestions for a pincode, to pre-fill address forms. Uses the India Post
 * directory loaded into PincodeArea (scripts/database/import-pincodes.ts); a pincode that isn't in it falls back
 * to the best guess from its first digits (src/lib/shipping/pincodeRegion.ts: state, and the city for big metros).
 * No network call to any outside service. Always a suggestion: the customer can change every field.
 */
export async function lookupPincode(pincode: string): Promise<PincodePlace> {
  if (!/^[1-9]\d{5}$/.test(pincode)) return { pincode, city: null, district: null, state: null, areas: [], source: "none" };
  const rows = await db.pincodeArea
    .findMany({ where: { pincode }, select: { office: true, officeType: true, delivery: true, district: true, state: true }, take: 200 })
    .catch(() => []);
  const found = placeFromRows(pincode, rows);
  if (found) return found;
  const g = regionForPincode(pincode);
  return { pincode, city: g.city, district: null, state: g.state, areas: [], source: g.state || g.city ? "guess" : "none" };
}

/** How many pincodes the directory has (Admin → Shipping shows whether it's loaded). */
export async function directorySize() {
  const [offices, pins] = await Promise.all([db.pincodeArea.count(), db.pincodeArea.groupBy({ by: ["pincode"], _count: true }).then((r) => r.length).catch(() => 0)]);
  return { offices, pincodes: pins };
}
