/** One-time code for high-value COD orders (QA-054). Settings → codOtpAbovePaise; 0 = off. */
export const COD_OTP_PURPOSE = "cod";

/** Needed when the cash to collect is at or above the limit and the delivery number isn't the account's own. */
export const codOtpNeeded = (payablePaise: number, abovePaise: number, shipPhone: string, accountPhone: string | null | undefined) =>
  abovePaise > 0 && payablePaise >= abovePaise && shipPhone !== accountPhone;
