import { db } from "@/lib/core/db";

/**
 * Records what a staff member did in the admin panel (shown on Admin → Activity log).
 * Never throws: a failed log write must not undo or block the action itself.
 */
export async function logActivity(
  actor: string,
  area: string,
  action: string,
  opts: { target?: string; targetId?: string; detail?: string } = {},
) {
  try {
    await db.activityLog.create({
      data: { actor, area, action, target: opts.target ?? null, targetId: opts.targetId ?? null, detail: opts.detail?.slice(0, 500) ?? null },
    });
  } catch (e) {
    console.error("activity log write failed", e);
  }
}
