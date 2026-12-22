import { NextResponse } from "next/server";
import { reportError } from "@/lib/core/monitor";
import { runFollowups } from "@/lib/orders/followups";

/**
 * Scheduled job (hourly): welcome messages for new accounts, review requests, reorder reminders and affiliate commission updates
 * after delivery. See src/lib/orders/followups.ts.
 * Call it with the header `x-cron-secret: <CRON_SECRET>`. Without CRON_SECRET it only runs in local development.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const allowed = secret ? req.headers.get("x-cron-secret") === secret : process.env.NODE_ENV !== "production";
  if (!allowed) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  try {
    const result = await runFollowups();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    await reportError(e, { where: "cron/followups" });
    return NextResponse.json({ ok: false, error: "Follow-up run failed" }, { status: 500 });
  }
}
