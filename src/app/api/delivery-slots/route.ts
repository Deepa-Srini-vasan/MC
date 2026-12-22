import { NextResponse } from "next/server";
import { slotDaysFor } from "@/lib/shipping/localBooking";
import { limitRequest } from "@/lib/core/rateLimit";

/**
 * Checkout asks this when the delivery pincode is complete: do our own riders deliver there, and
 * which slots are open (full ones come back with full: true, shown greyed out)? No personal data:
 * the pincode only. /api/orders re-checks the chosen slot inside the order transaction.
 */
export async function GET(req: Request) {
  const limited = limitRequest(req, "deliverySlots");
  if (limited) return limited;
  const pin = new URL(req.url).searchParams.get("pin") ?? "";
  if (!/^[1-9]\d{5}$/.test(pin)) return NextResponse.json({ local: false, feePaise: 0, days: [] });
  const r = await slotDaysFor(pin);
  return NextResponse.json(
    { local: r.local, feePaise: r.feePaise, days: r.local ? r.days.map((d) => ({ date: d.date, slots: d.slots.map((s) => ({ slotId: s.slotId, startMin: s.startMin, endMin: s.endMin, full: s.full })) })) : [] },
    { headers: { "Cache-Control": "no-store" } },
  );
}
