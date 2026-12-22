import type { DEFAULT_SETTINGS } from "@/lib/core/settings";

/**
 * Allowed values for each store setting (Admin → Settings). The settings page uses these to show switches and menus
 * instead of number codes, and saveSettings uses them so a mistyped value (Guest checkout = 5, Courier choice = 7)
 * is refused instead of saved.
 */
export type SettingKey = keyof typeof DEFAULT_SETTINGS;
export type SettingRule =
  | { kind: "onOff" }
  | { kind: "choice"; options: readonly (readonly [number, string])[] }
  | { kind: "number"; min: number; max: number; whole: boolean; offAtZero?: boolean };

const ON_OFF = [
  "guestCheckoutOn", "giftWrapEnabled", "payLapsedMessageOn", "welcomeMessagesOn", "socialProofOn", "customerCancelOn",
  "customerAddressChangeOn", "recommendationsOn", "orderAutoTagsOn", "vipPriorityOn", "googleFeedOn", "emiOn", "payLaterOn",
  "paymentGatewayChoice", "pushOn", "pushOrderUpdates", "productApprovalOn", "oneTapOn", "chatOn", "whatsappBot", "orderSms",
  "localDeliveryOn",
] as const satisfies readonly SettingKey[];

const CHOICES: Partial<Record<SettingKey, readonly (readonly [number, string])[]>> = {
  partialCodMode: [[0, "Never"], [1, "Only on risky COD orders"], [2, "On every COD order"]],
  courierRule: [[0, "Shiprocket's recommendation"], [1, "Cheapest"], [2, "Fastest"], [3, "Best value"]],
  paymentGateway: [[0, "Razorpay"], [1, "Cashfree"]],
};

const PERCENT = [
  "shippingGstPct", "b2bAdvancePct", "b2bSlab1Pct", "b2bSlab2Pct", "b2bSlab3Pct", "tierDiscountDistributor", "tierDiscountRetailer",
  "tierDiscountCorporate", "tierDiscountInstitution", "subscriptionDiscountPct", "loyaltyEarnPct", "loyaltyMaxRedeemPct",
  "partialCodAdvancePct", "marketplaceMarkupPct", "courierMaxRtoPct",
] as const satisfies readonly SettingKey[];

/** Ranges that differ from "a whole number, 0 or more" (₹ amounts are checked in rupees). */
const RANGES: Partial<Record<SettingKey, [number, number]>> = {
  codRiskAdvanceScore: [0, 100],
  codRiskBlockScore: [0, 100],
  chatOpenHour: [0, 23],
  chatCloseHour: [1, 24],
  payReminderMinutes: [0, 25],
  productionSalesDays: [7, 180],
  giftCardValidityMonths: [12, 120],
  chatRetentionDays: [30, 3650],
  emiRatePct: [0, 60],
  tierSilverEarnPct: [100, 1000],
  tierGoldEarnPct: [100, 1000],
  tierPlatinumEarnPct: [100, 1000],
  shippingSlabGrams: [1, 100000],
};

const MAX_RUPEES = 10_000_000; // ₹1 crore: far above any real fee or threshold, catches extra zeros

export function settingRule(key: SettingKey): SettingRule {
  if ((ON_OFF as readonly string[]).includes(key)) return { kind: "onOff" };
  const options = CHOICES[key];
  if (options) return { kind: "choice", options };
  if (key.endsWith("Paise")) return { kind: "number", min: 0, max: MAX_RUPEES, whole: false };
  if ((PERCENT as readonly string[]).includes(key)) return { kind: "number", min: 0, max: 100, whole: false };
  const [min, max] = RANGES[key] ?? [0, 100000];
  return { kind: "number", min, max, whole: key !== "emiRatePct" };
}

const fmt = (n: number) => n.toLocaleString("en-IN");

/**
 * Checks one submitted value (as typed: rupees for ₹ settings). Returns the number to keep, in the units the form
 * uses, or an error in plain words naming the setting.
 */
export function checkSetting(key: SettingKey, label: string, raw: string): { value: number } | { error: string } {
  const rule = settingRule(key);
  const text = raw.trim();
  const n = Number(text);
  if (text === "" || !Number.isFinite(n)) return { error: `${label}: enter a number.` };
  if (rule.kind === "onOff") return n === 0 || n === 1 ? { value: n } : { error: `${label}: choose On or Off.` };
  if (rule.kind === "choice") {
    return rule.options.some(([v]) => v === n) ? { value: n } : { error: `${label}: choose one of the options.` };
  }
  if (n < rule.min || n > rule.max) return { error: `${label}: must be between ${fmt(rule.min)} and ${fmt(rule.max)}.` };
  if (rule.whole && !Number.isInteger(n)) return { error: `${label}: must be a whole number.` };
  if (!rule.whole && Math.round(n * 100) !== Math.round(n * 1000) / 10) return { error: `${label}: use at most 2 decimal places.` };
  return { value: n };
}

/** Rules between settings, checked on the values that would be saved (in stored units: paise for ₹). */
export function checkSettingPairs(v: Record<SettingKey, number>): string[] {
  const errors: string[] = [];
  if (v.chatCloseHour <= v.chatOpenHour) errors.push("Chat: the closing hour must be after the opening hour.");
  if (v.tierGoldPaise <= v.tierSilverPaise) errors.push("Gold tier spend must be more than Silver tier spend.");
  if (v.tierPlatinumPaise <= v.tierGoldPaise) errors.push("Platinum tier spend must be more than Gold tier spend.");
  if (v.codRiskAdvanceScore > v.codRiskBlockScore) {
    errors.push("The risk score that needs an advance can't be above the score that turns off COD.");
  }
  if (v.cartReminder2Hours && v.cartReminder2Hours <= v.cartReminder1Hours) {
    errors.push("The second cart reminder must come after the first.");
  }
  const slabs = [v.b2bSlab1Cases, v.b2bSlab2Cases, v.b2bSlab3Cases];
  if (!(slabs[0] < slabs[1] && slabs[1] < slabs[2])) errors.push("Bulk discount slabs must go up: slab 1 < slab 2 < slab 3 cases.");
  return errors;
}
