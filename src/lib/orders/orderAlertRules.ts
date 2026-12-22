/**
 * New-order alerts to staff (pure rules; the sending is in src/lib/orders/orderAlerts.ts).
 * Recipients are typed on Admin → Store info & banner → New-order alerts.
 */

export const MAX_ALERT_RECIPIENTS = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const split = (text: string) =>
  text
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** 10-digit Indian mobile from "+91 98765 43210", "098765 43210", etc.; null if it isn't one. */
export function alertPhone(input: string) {
  const digits = input.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export type AlertRecipients = { phones: string[]; emails: string[] };

/** Reads the two text boxes. Duplicates are dropped; anything unreadable is an error naming it. */
export function parseAlertRecipients(phonesText: string, emailsText: string): AlertRecipients | { error: string } {
  const phones: string[] = [];
  for (const raw of split(phonesText)) {
    const p = alertPhone(raw);
    if (!p) return { error: `“${raw}” isn't a 10-digit Indian mobile number.` };
    if (!phones.includes(p)) phones.push(p);
  }
  const emails: string[] = [];
  for (const raw of split(emailsText)) {
    const e = raw.toLowerCase();
    if (e.length > 120 || !EMAIL_RE.test(e)) return { error: `“${raw}” doesn't look like an email address.` };
    if (!emails.includes(e)) emails.push(e);
  }
  if (phones.length > MAX_ALERT_RECIPIENTS) return { error: `Add up to ${MAX_ALERT_RECIPIENTS} WhatsApp numbers.` };
  if (emails.length > MAX_ALERT_RECIPIENTS) return { error: `Add up to ${MAX_ALERT_RECIPIENTS} email addresses.` };
  return { phones, emails };
}

/** Stored form: one value per line. Unreadable stored entries are skipped rather than blocking alerts. */
export function storedRecipients(phonesValue: string, emailsValue: string): AlertRecipients {
  const phones = [...new Set(split(phonesValue).map(alertPhone).filter((p): p is string => !!p))].slice(0, MAX_ALERT_RECIPIENTS);
  const emails = [...new Set(split(emailsValue).map((e) => e.toLowerCase()).filter((e) => EMAIL_RE.test(e)))].slice(0, MAX_ALERT_RECIPIENTS);
  return { phones, emails };
}

export type AlertOrder = {
  number: string;
  totalPaise: number;
  paymentMethod: string;
  paymentStatus: string;
  itemCount: number;
  shipName: string;
  shipCity: string;
  shipState: string;
  isBusiness: boolean;
  isLocal: boolean;
};

const rupees = (paise: number) => {
  const d = paise % 100 === 0 ? 0 : 2;
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
};

function payment(o: AlertOrder) {
  if (o.paymentStatus === "PAID") return "Paid";
  if (o.paymentMethod === "COD") return o.paymentStatus === "COD_DUE" ? "Cash on delivery" : "Cash on delivery (to confirm)";
  if (o.paymentStatus === "CREDIT_DUE") return "Business credit";
  return "Payment pending";
}

/** One short message for WhatsApp and email. No phone number or street address: alerts can sit on shared phones. */
export function newOrderAlertText(o: AlertOrder, adminUrl: string) {
  const kind = o.isBusiness ? "New business order" : "New order";
  const items = `${o.itemCount} item${o.itemCount === 1 ? "" : "s"}`;
  const delivery = o.isLocal ? " · Local delivery" : "";
  return `${kind} ${o.number}: ${rupees(o.totalPaise)} · ${payment(o)} · ${items} · ${o.shipName}, ${o.shipCity}, ${o.shipState}${delivery}. Open: ${adminUrl}`;
}
