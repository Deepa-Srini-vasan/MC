import { NextResponse } from "next/server";
import { getSettings } from "@/lib/core/settings";
import { checkPincode, etaDate } from "@/lib/shipping/shipping";
import { lookupPincode } from "@/lib/shipping/pincodeDirectory";

/**
 * Delivery check for a pincode (serviceable, COD, delivery estimate) plus `place`: city, district,
 * state and area names to pre-fill the address form (src/lib/shipping/pincodeDirectory.ts).
 */
export async function GET(req: Request) {
  const pin = new URL(req.url).searchParams.get("pin") ?? "";
  const [r, place, settings] = await Promise.all([checkPincode(pin), lookupPincode(pin), getSettings()]);
  // Never say "cash on delivery available" while the store doesn't offer it at all.
  const codAllowed = r.codAllowed && settings.codMaxOrderPaise > 0;
  return NextResponse.json({ ...r, codAllowed, eta: r.etaDays ? etaDate(r.etaDays) : null, place }, { headers: { "Cache-Control": "private, max-age=300" } });
}
