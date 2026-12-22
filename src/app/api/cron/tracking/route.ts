import { NextResponse } from "next/server";
import { reportError } from "@/lib/core/monitor";
import { syncAllInTransit } from "@/lib/shipping/courier/sync";

/**
 * Scheduled job: pulls courier tracking for every shipment still moving (marks delivered orders,
 * opens failed-delivery cases, moves returns to RTO).
 * Call it every 1–2 hours with the header `x-cron-secret: <CRON_SECRET>`.
 * Without CRON_SECRET it only runs in local development.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const allowed = secret ? req.headers.get("x-cron-secret") === secret : process.env.NODE_ENV !== "production";
  if (!allowed) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  try {
    const result = await syncAllInTransit();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    await reportError(e, { where: "cron/tracking" });
    return NextResponse.json({ ok: false, error: "Tracking sync failed. See the server log." }, { status: 500 });
  }
}
