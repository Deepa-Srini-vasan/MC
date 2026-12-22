import { unstable_cache } from "next/cache";
import type { Coupon } from "@prisma/client";
import { db } from "@/lib/core/db";

/** Switched on, inside its dates and not used up. */
export function couponIsLive(c: Pick<Coupon, "isActive" | "startsAt" | "endsAt" | "usageLimit" | "usedCount">, now = new Date()) {
  return c.isActive && (!c.startsAt || c.startsAt <= now) && (!c.endsAt || c.endsAt > now) && (c.usageLimit == null || c.usedCount < c.usageLimit);
}

/**
 * Is the pop-up's coupon still usable? Cached for 5 minutes across requests, so showing the
 * pop-up doesn't add a database query to every page view.
 */
export const popupCouponLive = unstable_cache(
  async (code: string) => {
    const c = await db.coupon.findUnique({ where: { code } });
    return !!c && couponIsLive(c);
  },
  ["welcome-popup-coupon"],
  { revalidate: 300 },
);
