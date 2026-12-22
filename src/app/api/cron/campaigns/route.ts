import { NextResponse } from "next/server";
import { reportError } from "@/lib/core/monitor";
import { runCampaigns } from "@/lib/marketing/campaigns";

/**
 * Scheduled job (every 5 minutes): starts broadcasts whose scheduled time has come, sends the next
 * batches of broadcasts that are already sending, and marks recipients who ordered within 7 days.
 * Call it with the header `x-cron-secret: <CRON_SECRET>`. Without CRON_SECRET it only runs in local development.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const allowed = secret ? req.headers.get("x-cron-secret") === secret : process.env.NODE_ENV !== "production";
  if (!allowed) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  try {
    const result = await runCampaigns();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    await reportError(e, { where: "cron/campaigns" });
    return NextResponse.json({ ok: false, error: "Broadcast run failed" }, { status: 500 });
  }
}
