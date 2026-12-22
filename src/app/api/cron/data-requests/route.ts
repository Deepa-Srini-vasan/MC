import { NextResponse } from "next/server";
import { reportError } from "@/lib/core/monitor";
import { runDueDeletions } from "@/lib/core/privacy";

/**
 * Scheduled job (daily): deletes (anonymises) customer accounts whose deletion grace period is over
 * (Settings → deletionGraceDays). A deletion that is no longer possible (e.g. a new order was placed
 * during the grace period) goes back to staff as an OPEN privacy request with the reason. Safe to run more often.
 * Call it with the header `x-cron-secret: <CRON_SECRET>`. Without CRON_SECRET it only runs in local development.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const allowed = secret ? req.headers.get("x-cron-secret") === secret : process.env.NODE_ENV !== "production";
  if (!allowed) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await runDueDeletions()) });
  } catch (e) {
    await reportError(e, { where: "cron/data-requests" });
    return NextResponse.json({ ok: false, error: "Privacy request job failed" }, { status: 500 });
  }
}
