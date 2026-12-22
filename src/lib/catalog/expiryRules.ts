/**
 * Expiry report and clearance (QA-109, QA-096). Pure rules: which bucket a batch is in, and a starting
 * clearance discount staff can change before the offer goes live.
 */
const DAY = 86400000;

export const EXPIRY_WINDOWS = [30, 60, 90, 180] as const;

export function daysLeft(expiry: Date, now = new Date()) {
  return Math.floor((expiry.getTime() - now.getTime()) / DAY);
}

export type ExpiryBucket = "EXPIRED" | "D30" | "D60" | "D90" | "LATER";
export function expiryBucket(days: number): ExpiryBucket {
  if (days < 0) return "EXPIRED";
  if (days <= 30) return "D30";
  if (days <= 60) return "D60";
  if (days <= 90) return "D90";
  return "LATER";
}
export const BUCKET_LABEL: Record<ExpiryBucket, string> = { EXPIRED: "Expired", D30: "0–30 days", D60: "31–60 days", D90: "61–90 days", LATER: "Over 90 days" };

/** Suggested clearance discount: deeper as expiry gets closer. None once expired (expired stock is never sold). */
export function suggestedClearancePct(days: number): number {
  if (days < 0) return 0;
  if (days <= 15) return 40;
  if (days <= 30) return 30;
  if (days <= 60) return 20;
  return 10;
}

/**
 * The clearance offer ends this many days before the batch's expiry, so the last sale still leaves the customer
 * time to use it (and the store's minimum shelf life at dispatch, if one is set).
 */
export function clearanceEnds(expiry: Date, minShelfLifeDays: number, now = new Date()) {
  const end = new Date(expiry.getTime() - Math.max(3, minShelfLifeDays) * DAY);
  return end > now ? end : null;
}

export const CLEARANCE_PREFIX = "Clearance · ";
