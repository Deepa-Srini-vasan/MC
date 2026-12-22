import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { STATS_DAYS, courierKey, parseBlocked, type CourierStat } from "@/lib/shipping/courierChoice";

const DAY = 86_400_000;
/** Setting row (text) holding the couriers staff never want to use. */
export const BLOCKED_COURIERS_KEY = "courier.blocked";

/**
 * Our own record with each courier company: parcels shipped in the last `days`, how many were delivered,
 * how many came back (RTO), and the average days from shipping to delivery. Keyed by courierKey(name).
 */
export async function courierStats(days = STATS_DAYS, now = new Date()) {
  const rows = await db.order.findMany({
    where: { shippedAt: { gte: new Date(+now - days * DAY) }, deliveryMode: "COURIER", courier: { not: null } },
    select: { courier: true, status: true, shippedAt: true, deliveredAt: true, events: { where: { status: "RTO" }, select: { id: true }, take: 1 } },
  });
  const stats = new Map<string, CourierStat & { name: string; dayTotal: number; timed: number }>();
  for (const r of rows) {
    const k = courierKey(r.courier!);
    const s = stats.get(k) ?? { name: r.courier!.trim(), shipped: 0, delivered: 0, rto: 0, avgDays: null, dayTotal: 0, timed: 0 };
    s.shipped++;
    if (r.events.length) s.rto++;
    else if (r.deliveredAt || ["DELIVERED", "RETURN_REQUESTED"].includes(r.status)) s.delivered++;
    if (r.deliveredAt && r.shippedAt) { s.dayTotal += (+r.deliveredAt - +r.shippedAt) / DAY; s.timed++; }
    stats.set(k, s);
  }
  for (const s of stats.values()) s.avgDays = s.timed ? Math.round((s.dayTotal / s.timed) * 10) / 10 : null;
  return stats;
}

/** Everything the choice rules need: settings, blocked names and our record. */
export async function courierChoiceContext(cod: boolean) {
  const [s, blockedRow, stats] = await Promise.all([getSettings(), db.setting.findUnique({ where: { key: BLOCKED_COURIERS_KEY } }), courierStats()]);
  return { rule: s.courierRule, cod, blocked: parseBlocked(blockedRow?.value), stats, maxRtoPct: s.courierMaxRtoPct };
}
