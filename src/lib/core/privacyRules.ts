/**
 * Privacy rights (India's Digital Personal Data Protection Act 2023): pure rules, no database.
 * Used by src/lib/core/privacy.ts (data access), the customer's /account/privacy page, the staff queue
 * (Admin → Customers → Privacy requests) and the daily job POST /api/cron/data-requests.
 * Tested by src/lib/core/privacyRules.test.ts.
 *
 * Nothing here is legal advice: timelines and retention periods are store settings or constants
 * with TODOs in README.md ("Privacy rights") for the owner, lawyer and accountant to confirm.
 */

export const DATA_REQUEST_TYPES = {
  EXPORT: "Download my data",
  CORRECTION: "Correct my data",
  DELETION: "Delete my account",
  GRIEVANCE: "Complaint (grievance)",
  OTHER: "Other privacy question",
} as const;
export type DataRequestType = keyof typeof DATA_REQUEST_TYPES;
export const isDataRequestType = (v: string): v is DataRequestType => v in DATA_REQUEST_TYPES;

export const DATA_REQUEST_STATUSES = {
  OPEN: "Open",
  SCHEDULED: "Deletion scheduled",
  DONE: "Done",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled by customer",
} as const;
export type DataRequestStatus = keyof typeof DATA_REQUEST_STATUSES;
/** Requests staff still have to act on (a scheduled deletion runs by itself but is still "open"). */
export const ACTIVE_REQUEST_STATUSES: DataRequestStatus[] = ["OPEN", "SCHEDULED"];

/** Types anyone may send from the public form (no account needed). Exports and deletions need a signed-in customer. */
export const PUBLIC_REQUEST_TYPES = ["GRIEVANCE", "CORRECTION", "OTHER"] as const satisfies readonly DataRequestType[];

/** A step-up check (fresh OTP) is needed for downloads and deletion when the sign-in is older than this. */
export const REAUTH_MAX_AGE_SEC = 15 * 60;
/** Customer downloads allowed per rolling 24 hours (each one is logged as a DataRequest). */
export const EXPORTS_PER_DAY = 3;
/** Public form: requests allowed per phone/email per rolling 24 hours (plus the per-IP limit). */
export const PUBLIC_REQUESTS_PER_DAY = 3;

/** Order statuses that are finished. Anything else is an open order and blocks deletion. */
export const CLOSED_ORDER_STATUSES = ["DELIVERED", "CANCELLED", "REFUNDED", "RTO"];
/** An unpaid online attempt (PENDING_PAYMENT, nothing paid) older than this is abandoned, not open. */
export const STALE_UNPAID_HOURS = 48;
/** Return statuses that are finished. */
export const CLOSED_RETURN_STATUSES = ["REJECTED", "REFUNDED", "REPLACED", "CLOSED", "CANCELLED"];
/** Subscriptions that will still create orders. PAUSED counts: it resumes by itself. */
export const LIVE_SUBSCRIPTION_STATUSES = ["ACTIVE", "PAUSED", "PAYMENT_ISSUE"];

const DAY = 86_400_000;

/** When staff must answer by: request time + `privacyResponseDays` (Settings). */
export function requestDueDate(createdAt: Date, responseDays: number) {
  const days = Math.max(1, Math.round(Number.isFinite(responseDays) ? responseDays : 30));
  return new Date(createdAt.getTime() + days * DAY);
}

/** When a scheduled deletion runs: request time + `deletionGraceDays` (0 = at the next daily run). */
export function deletionDate(requestedAt: Date, graceDays: number) {
  const days = Math.max(0, Math.round(Number.isFinite(graceDays) ? graceDays : 7));
  return new Date(requestedAt.getTime() + days * DAY);
}

export const isDeletionDue = (r: { status: string; type: string; scheduledFor: Date | null }, now: Date) =>
  r.type === "DELETION" && r.status === "SCHEDULED" && !!r.scheduledFor && r.scheduledFor <= now;

/** True when the session was started (or refreshed by a fresh OTP) within the last 15 minutes. */
export function isSessionFresh(iatSec: number, now: Date, maxAgeSec = REAUTH_MAX_AGE_SEC) {
  if (!Number.isFinite(iatSec) || iatSec <= 0) return false;
  const age = now.getTime() / 1000 - iatSec;
  return age >= -60 && age <= maxAgeSec;
}

/** Request reference shown to customers, e.g. PR-7K3Q9D. Letters without look-alikes (no 0/O, 1/I). */
const REF_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export function requestNumber(randomBytes: Uint8Array) {
  if (randomBytes.length < 6) throw new Error("Need 6 random bytes");
  return "PR-" + Array.from(randomBytes.slice(0, 6), (b) => REF_ALPHABET[b % REF_ALPHABET.length]).join("");
}

/** Login phone of a deleted account. Not a valid mobile (so no message can be sent) and unique. */
export const deletedPhone = (randomHex: string) => `deleted:${randomHex}`;
export const isDeletedPhone = (phone: string) => phone.startsWith("deleted:");

/* ---------------- Deletion eligibility ---------------- */

export type DeletionFacts = {
  role: string;
  deletedAt: Date | null;
  orders: { number: string; status: string; paymentStatus: string; channel: string; totalPaise: number; amountPaidPaise: number; createdAt: Date }[];
  returns: { number: string; status: string }[];
  subscriptions: { id: string; status: string }[];
  isBusinessOwner: boolean;
  isBusinessMember: boolean;
  walletPaise: number;
};

export type DeletionBlockCode =
  | "ALREADY_DELETED" | "NOT_CUSTOMER" | "OPEN_ORDER" | "REFUND_DUE" | "UNPAID_CREDIT"
  | "OPEN_RETURN" | "ACTIVE_SUBSCRIPTION" | "BUSINESS" | "WALLET";
export type DeletionBlock = { code: DeletionBlockCode; numbers?: string[]; amountPaise?: number; count?: number };

/** An order still in progress. Old unpaid online attempts (nothing paid, 48 h+) are abandoned, not open. */
export function isOpenOrder(o: DeletionFacts["orders"][number], now: Date) {
  if (CLOSED_ORDER_STATUSES.includes(o.status)) return false;
  if (o.status === "PENDING_PAYMENT" && o.amountPaidPaise <= 0 && o.paymentStatus !== "PAID" && now.getTime() - o.createdAt.getTime() > STALE_UNPAID_HOURS * 3600_000) return false;
  return true;
}

/**
 * Why the account can't be deleted yet (empty list = it can). Money is never forfeited silently:
 * a wallet balance blocks deletion unless the customer ticked "I give up my wallet balance of ₹X"
 * for at least the current balance (`walletWaivedPaise`).
 */
export function deletionBlocks(f: DeletionFacts, opts: { now: Date; walletWaivedPaise?: number }): DeletionBlock[] {
  if (f.deletedAt) return [{ code: "ALREADY_DELETED" }];
  if (f.role !== "CUSTOMER") return [{ code: "NOT_CUSTOMER" }];
  const out: DeletionBlock[] = [];
  const open = f.orders.filter((o) => isOpenOrder(o, opts.now));
  if (open.length) out.push({ code: "OPEN_ORDER", numbers: open.map((o) => o.number) });
  const refundDue = f.orders.filter((o) => o.paymentStatus === "REFUND_PENDING");
  if (refundDue.length) out.push({ code: "REFUND_DUE", numbers: refundDue.map((o) => o.number) });
  const unpaid = f.orders.filter((o) => o.channel === "B2B" && o.status !== "CANCELLED" && o.amountPaidPaise < o.totalPaise && o.paymentStatus !== "PAID");
  if (unpaid.length) out.push({ code: "UNPAID_CREDIT", numbers: unpaid.map((o) => o.number), amountPaise: unpaid.reduce((s, o) => s + o.totalPaise - o.amountPaidPaise, 0) });
  const returns = f.returns.filter((r) => !CLOSED_RETURN_STATUSES.includes(r.status));
  if (returns.length) out.push({ code: "OPEN_RETURN", numbers: returns.map((r) => r.number) });
  const subs = f.subscriptions.filter((s) => LIVE_SUBSCRIPTION_STATUSES.includes(s.status));
  if (subs.length) out.push({ code: "ACTIVE_SUBSCRIPTION", count: subs.length });
  if (f.isBusinessOwner || f.isBusinessMember) out.push({ code: "BUSINESS" });
  if (f.walletPaise > 0 && (opts.walletWaivedPaise ?? 0) < f.walletPaise) out.push({ code: "WALLET", amountPaise: f.walletPaise });
  return out;
}

/** Plain-English reason for staff screens and the activity log (the storefront uses i18n keys privacy.block.*). */
export function blockText(b: DeletionBlock): string {
  const list = b.numbers?.length ? ` (${b.numbers.slice(0, 5).join(", ")}${b.numbers.length > 5 ? "…" : ""})` : "";
  const money = (p = 0) => `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: p % 100 ? 2 : 0 })}`;
  switch (b.code) {
    case "ALREADY_DELETED": return "Account already deleted";
    case "NOT_CUSTOMER": return "Not a customer account (staff accounts are switched off on Staff & roles)";
    case "OPEN_ORDER": return `Open orders${list}`;
    case "REFUND_DUE": return `Refund still owed to the customer${list}`;
    case "UNPAID_CREDIT": return `Unpaid business credit of ${money(b.amountPaise)}${list}`;
    case "OPEN_RETURN": return `Open returns${list}`;
    case "ACTIVE_SUBSCRIPTION": return `${b.count} subscription${b.count === 1 ? "" : "s"} not cancelled`;
    case "BUSINESS": return "Owner or member of a business (B2B) account";
    case "WALLET": return `Wallet balance of ${money(b.amountPaise)} not given up`;
  }
}

/* ---------------- What deletion changes ---------------- */

/**
 * The User fields after deletion. Orders and invoices keep pointing at this row, so it stays, with
 * every personal field blanked. Marketing is switched off and the phone can never receive messages.
 * Role, loyalty tier history and created date are kept (not personal on their own; reports use them).
 */
export function anonymisedUserFields(placeholderPhone: string, now: Date) {
  return {
    phone: placeholderPhone,
    name: null,
    email: null,
    loginEmail: null, // email + password login goes with the account
    password: null,
    altPhone: null,
    birthday: null,
    birthdayBonusYear: null,
    gender: null,
    language: null,
    dietPrefs: "",
    kidsAges: "",
    avatarFile: null,
    jobTitle: null,
    emergencyName: null,
    emergencyPhone: null,
    referralCode: null,
    marketingOptOut: true,
    adminNote: null,
    blockedReason: null,
    codDisabledReason: null,
    deletedAt: now,
  };
}

/**
 * Order fields blanked on deletion. The shipping snapshot (name, phone, address, GSTIN) stays as
 * issued because it is printed on the GST invoice; gift messages and the COD risk check do not
 * appear on the invoice and are removed.
 */
export function anonymisedOrderFields(now: Date) {
  return { giftMessage: null, giftFrom: null, riskScore: null, riskFlags: null, deliveryOtp: null, customerDeletedAt: now };
}

/** Subscription shipping snapshots are not invoices: blanked (subscriptions must already be cancelled). */
export const ANONYMISED_SUBSCRIPTION_FIELDS = {
  shipName: "Deleted customer", shipPhone: "", shipLine1: "-", shipLine2: null, shipCity: "-", shipState: "-", shipPincode: "-", mandateRef: null, cancelReason: null,
};

/**
 * What happens to each kind of data on deletion (shown to the customer before they confirm and on
 * the staff screen). Keep in step with executeDeletion() in src/lib/core/privacy.ts.
 */
export const DELETION_PLAN = {
  removed: [
    "Name, email, alternate mobile, birthday, gender, language, food and family preferences",
    "Saved addresses, wishlist, saved cart, back-in-stock alerts",
    "Review photos and return photos; your name on reviews and questions (the text stays, shown as from a customer)",
    "Marketing consent history, message preferences and the WhatsApp/SMS log entries addressed to you",
    "Club points (cancelled) and your referral code",
  ],
  kept: [
    "Orders, GST invoices and credit notes, exactly as issued, including the delivery name, phone and address printed on them (tax law requires us to keep these)",
    "Payment, refund and wallet ledger entries (money records)",
    "Gift cards you bought (the recipient can still use them)",
  ],
} as const;

/* ---------------- Public request form ---------------- */

export type PublicRequestInput = { type: string; name: string; phone: string; email: string; message: string; website?: string };
export type PublicRequestError = "type" | "name" | "contact" | "phone" | "email" | "message";
export type PublicRequestCheck =
  | { ok: true; type: (typeof PUBLIC_REQUEST_TYPES)[number]; name: string; phone: string | null; email: string | null; message: string }
  | { ok: false; error: PublicRequestError }
  | { ok: false; bot: true };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Validates the public privacy request form. `website` is a hidden honeypot that people leave empty. */
export function checkPublicRequest(input: PublicRequestInput, normalisePhone: (s: string) => string | null): PublicRequestCheck {
  if (input.website && input.website.trim()) return { ok: false, bot: true };
  const type = input.type as (typeof PUBLIC_REQUEST_TYPES)[number];
  if (!(PUBLIC_REQUEST_TYPES as readonly string[]).includes(type)) return { ok: false, error: "type" };
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) return { ok: false, error: "name" };
  const rawPhone = input.phone.trim();
  const email = input.email.trim().toLowerCase();
  if (!rawPhone && !email) return { ok: false, error: "contact" };
  const phone = rawPhone ? normalisePhone(rawPhone) : null;
  if (rawPhone && !phone) return { ok: false, error: "phone" };
  if (email && (email.length > 120 || !EMAIL_RE.test(email))) return { ok: false, error: "email" };
  const message = input.message.trim();
  if (message.length < 10 || message.length > 2000) return { ok: false, error: "message" };
  return { ok: true, type, name, phone, email: email || null, message };
}
