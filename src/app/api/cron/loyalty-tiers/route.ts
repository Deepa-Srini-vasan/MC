import { NextResponse } from "next/server";
import { reportError } from "@/lib/core/monitor";
import { refreshAllTiers } from "@/lib/marketing/loyaltyTiers";

/**
 * Scheduled job (nightly): recalculates loyalty tiers for every customer with an order in the last
 * 13 months, so tiers drop as spend older than 12 months ages out. Customers moving up get a
 * congratulations WhatsApp; nobody is messaged about a move down.
 * Call it with the header `x-cron-secret: <CRON_SECRET>`. Without CRON_SECRET it only runs in local development.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const allowed = secret ? req.headers.get("x-cron-secret") === secret : process.env.NODE_ENV !== "production";
  if (!allowed) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  try {
    const result = await refreshAllTiers();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    await reportError(e, { where: "cron/loyalty-tiers" });
    return NextResponse.json({ ok: false, error: "Tier recalculation failed" }, { status: 500 });
  }
}
