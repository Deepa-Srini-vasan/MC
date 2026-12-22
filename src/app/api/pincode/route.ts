import { NextResponse } from "next/server";
import { checkPincode, etaDate } from "@/lib/shipping/shipping";
import { lookupPincode } from "@/lib/shipping/pincodeDirectory";

/**
 * Delivery check for a pincode (serviceable, COD, delivery estimate) plus `place`: city, district,
 * state and area names to pre-fill the address form (src/lib/shipping/pincodeDirectory.ts).
 */
export async function GET(req: Request) {
  const pin = new URL(req.url).searchParams.get("pin") ?? "";
  const [r, place] = await Promise.all([checkPincode(pin), lookupPincode(pin)]);
  return NextResponse.json({ ...r, eta: r.etaDays ? etaDate(r.etaDays) : null, place }, { headers: { "Cache-Control": "private, max-age=300" } });
}
