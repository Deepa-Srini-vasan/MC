import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { notify } from "@/lib/messaging/notify";
import { rupees } from "@/lib/core/money";
import { siteUrl } from "@/lib/core/site";
import { creditWallet, notifyWalletCredit } from "@/lib/payments/wallet";
import { simulatedFee } from "@/lib/payments/reconcile";

/**
 * Gift cards (prepaid vouchers).
 *
 * - Sold without GST: a voucher is not a supply of goods. GST is charged on the normal invoice when
 *   the wallet money is spent on products. So gift card sales never create an Order or an invoice;
 *   the payment is a GatewayPayment with no order (reconciliation knows it by GiftCard.paymentRef).
 * - The code is 16 characters from an unambiguous alphabet, shown as XXXX-XXXX-XXXX-XXXX. Only its
 *   sha256 and last 4 characters are stored. The full code is shown once to the buyer (immediate
 *   delivery) and sent to the recipient on WhatsApp; it is never logged.
 * - A card scheduled for a later date gets its code when it is sent (the cron job), because we
 *   can't keep the code until then. "Resend" also issues a fresh code; the old one stops working.
 * - Redeeming moves the full amount into the redeemer's store wallet (WalletEntry GIFT_CARD).
 * - Validity: giftCardValidityMonths (never less than 12, in line with RBI prepaid-instrument and
 *   consumer norms), counted from the day the card is delivered. Unredeemed cards expire; money
 *   already in a wallet does NOT expire (kept simple on purpose).
 */

/** No 0/O, 1/I: easy to read out and type. 32 symbols × 16 = 80 bits. */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const GIFT_AMOUNTS_PAISE = [25000, 50000, 100000, 200000] as const;
export const GIFT_MIN_PAISE = 10000;
export const GIFT_MAX_PAISE = 1000000;
export const MIN_VALIDITY_MONTHS = 12;

export const GIFT_STATUS_LABEL: Record<string, string> = {
  PENDING_PAYMENT: "Awaiting payment",
  ACTIVE: "Active",
  REDEEMED: "Redeemed",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

/** Placeholder hashes for cards that have no code yet (unpaid, or scheduled for later). Never match a real sha256. */
const placeholderHash = (kind: "pending" | "unsent") => `${kind}:${crypto.randomUUID()}`;
export const hasCode = (codeHash: string) => /^[0-9a-f]{64}$/.test(codeHash);

export function generateCode() {
  let raw = "";
  for (let i = 0; i < 16; i++) raw += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return raw.match(/.{4}/g)!.join("-");
}

/** What the customer typed → the 16 bare characters, or null if it can't be a code. */
export function normaliseCode(input: string) {
  const s = String(input ?? "").toUpperCase().replace(/[\s-]/g, "");
  if (s.length !== 16) return null;
  for (const ch of s) if (!CODE_ALPHABET.includes(ch)) return null;
  return s;
}

export const hashCode = (bare: string) => crypto.createHash("sha256").update(bare).digest("hex");

function newCode() {
  const code = generateCode();
  const bare = code.replace(/-/g, "");
  return { code, codeHash: hashCode(bare), last4: bare.slice(-4) };
}

export async function validityMonths() {
  const s = await getSettings();
  return Math.max(MIN_VALIDITY_MONTHS, Math.floor(s.giftCardValidityMonths || MIN_VALIDITY_MONTHS));
}

export function addMonths(d: Date, months: number) {
  const x = new Date(d);
  x.setMonth(x.getMonth() + months);
  return x;
}

export const maskPhone = (p?: string | null) => (p ? `${p.slice(0, 2)}xxxxxx${p.slice(-2)}` : "—");
const longDate = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** Amount check shared by the storefront and admin: ₹100 to ₹10,000 in whole rupees. */
export function checkAmount(paise: number): string | null {
  if (!Number.isInteger(paise) || paise % 100 !== 0) return "Enter the amount in whole rupees";
  if (paise < GIFT_MIN_PAISE || paise > GIFT_MAX_PAISE) return `Gift cards are ${rupees(GIFT_MIN_PAISE)} to ${rupees(GIFT_MAX_PAISE)}`;
  return null;
}

/** Plain text, one line, no control or bidi characters. */
export function cleanLine(raw: unknown, max: number) {
   
  const t = String(raw ?? "").normalize("NFC").replace(/[\u0000-\u001F\u007F​‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim();
  return t.slice(0, max);
}

/* ---------- Purchase ---------- */

export type GiftCardInput = {
  buyerId: string;
  amountPaise: number;
  recipientName: string;
  recipientPhone: string;
  fromName: string;
  message?: string | null;
  sendAt?: Date | null;
};

/** Step 1 of buying: an unpaid card with no code yet. */
export async function createPendingGiftCard(input: GiftCardInput) {
  const months = await validityMonths();
  return db.giftCard.create({
    data: {
      codeHash: placeholderHash("pending"), last4: "----", amountPaise: input.amountPaise, status: "PENDING_PAYMENT",
      buyerId: input.buyerId, recipientName: input.recipientName, recipientPhone: input.recipientPhone,
      fromName: input.fromName, message: input.message || null, sendAt: input.sendAt ?? null,
      expiresAt: addMonths(input.sendAt ?? new Date(), months),
    },
  });
}

/** What the payment gateway should charge for a card (the face value; no GST on vouchers). */
export const giftCardChargePaise = (c: { amountPaise: number }) => c.amountPaise;

/**
 * Payment confirmed (verify route, webhook or test gateway). Safe to call more than once: only the
 * first call activates the card and returns the code; later calls return { code: null }.
 */
export async function activateGiftCard(id: string, paymentRef: string, gateway: "RAZORPAY" | "TEST") {
  const card = await db.giftCard.findUnique({ where: { id } });
  if (!card || card.status !== "PENDING_PAYMENT") return { card, code: null as string | null };
  const now = new Date();
  const immediate = !card.sendAt || card.sendAt <= now;
  const months = await validityMonths();
  const fresh = newCode();
  const claimed = await db.giftCard.updateMany({
    where: { id, status: "PENDING_PAYMENT" },
    data: {
      status: "ACTIVE", paidAt: now, paymentRef,
      // Scheduled cards get their code when they are sent.
      codeHash: immediate ? fresh.codeHash : placeholderHash("unsent"),
      last4: immediate ? fresh.last4 : "----",
      sentAt: immediate ? now : null,
      expiresAt: addMonths(immediate ? now : card.sendAt!, months),
    },
  });
  if (claimed.count !== 1) return { card: await db.giftCard.findUnique({ where: { id } }), code: null };
  if (gateway === "TEST") await recordTestGiftCardPayment(paymentRef, card.amountPaise);
  const active = await db.giftCard.findUniqueOrThrow({ where: { id } });
  if (immediate) await sendCodeToRecipient(active, fresh.code);
  await notifyBuyer(active, immediate ? "sent" : "scheduled");
  return { card: active, code: immediate ? fresh.code : null };
}

/** Dev test gateway: the payment is stored like a real one (simulated fee), without an order. */
async function recordTestGiftCardPayment(paymentId: string, amountPaise: number) {
  try {
    await db.gatewayPayment.upsert({
      where: { paymentId },
      create: { gateway: "TEST", paymentId, kind: "PAYMENT", orderId: null, amountPaise, ...simulatedFee(amountPaise), method: "upi", status: "captured", capturedAt: new Date() },
      update: {},
    });
  } catch (e) {
    console.error("test gift card payment record failed", e);
  }
}

type CardForMessage = { id: string; amountPaise: number; recipientName: string | null; recipientPhone: string | null; fromName: string | null; message: string | null; expiresAt: Date; last4: string; sendAt: Date | null; buyerId: string | null };

async function sendCodeToRecipient(card: CardForMessage, code: string) {
  if (!card.recipientPhone) return;
  const from = card.fromName || "Nutri Foodzee";
  const note = card.message ? ` Their message: “${card.message}”` : "";
  await notify("WHATSAPP", card.recipientPhone, "gift_card_received",
    `Hi ${card.recipientName || "there"}, ${from} sent you a Nutri Foodzee gift card worth ${rupees(card.amountPaise)}.${note} Your code: ${code}. Add it to your wallet at ${siteUrl()}/gift-cards/redeem and use it on any order before ${longDate(card.expiresAt)}.`);
}

async function notifyBuyer(card: CardForMessage, what: "sent" | "scheduled") {
  if (!card.buyerId) return;
  const buyer = await db.user.findUnique({ where: { id: card.buyerId }, select: { phone: true } });
  if (!buyer) return;
  const who = card.recipientName || "your recipient";
  const body = what === "sent"
    ? `Your ${rupees(card.amountPaise)} gift card for ${who} (code ending ${card.last4}) has been sent to them on WhatsApp. Thank you for gifting millets!`
    : `Thank you! Your ${rupees(card.amountPaise)} gift card for ${who} is paid and will be sent to them on WhatsApp on ${longDate(card.sendAt!)}.`;
  await notify("WHATSAPP", buyer.phone, "gift_card_purchase", body);
}

/* ---------- Redeem (with brute-force lockout) ---------- */

const WINDOW_MS = 15 * 60_000;
const MAX_FAILS_USER = 5;
// Many customers can share one public IP (mobile networks), so the IP limit is looser than the per-account one.
const MAX_FAILS_IP = 20;
const g = globalThis as unknown as { __giftFails?: Map<string, number[]> };
// NOTE: kept in this server process's memory, like src/lib/core/rateLimit.ts. With several instances each
// keeps its own counts; 80-bit codes make guessing hopeless anyway, this just stops scripted attempts early.
const fails: Map<string, number[]> = (g.__giftFails ??= new Map());

function recent(key: string) {
  const now = Date.now();
  const list = (fails.get(key) ?? []).filter((t) => t > now - WINDOW_MS);
  fails.set(key, list);
  return list;
}
function lockedFor(userId: string, ip: string) {
  const u = recent(`u:${userId}`);
  const i = recent(`ip:${ip}`);
  const until = Math.max(u.length >= MAX_FAILS_USER ? u[0] + WINDOW_MS : 0, i.length >= MAX_FAILS_IP ? i[0] + WINDOW_MS : 0);
  return until > Date.now() ? Math.ceil((until - Date.now()) / 60_000) : 0;
}
function recordFail(userId: string, ip: string) {
  const now = Date.now();
  if (fails.size > 10_000) for (const [k, ts] of fails) if (!ts.length || ts[ts.length - 1] <= now - WINDOW_MS) fails.delete(k);
  recent(`u:${userId}`).push(now);
  recent(`ip:${ip}`).push(now);
  return MAX_FAILS_USER - recent(`u:${userId}`).length;
}

export type RedeemResult = { ok: true; amountPaise: number; last4: string } | { ok: false; error: string; locked?: boolean };

export async function redeemGiftCard(rawCode: string, userId: string, ip: string): Promise<RedeemResult> {
  const wait = lockedFor(userId, ip);
  if (wait) return { ok: false, locked: true, error: `Too many incorrect codes. For your security, please try again in ${wait} minute${wait > 1 ? "s" : ""}.` };
  const wrong = (): RedeemResult => {
    const left = recordFail(userId, ip);
    return left > 0
      ? { ok: false, error: `That gift card code isn't valid. Check it and try again (${left} attempt${left > 1 ? "s" : ""} left).` }
      : { ok: false, locked: true, error: "Too many incorrect codes. For your security, please try again in 15 minutes." };
  };
  const bare = normaliseCode(rawCode);
  if (!bare) return wrong();
  const card = await db.giftCard.findUnique({ where: { codeHash: hashCode(bare) } });
  if (!card) return wrong();
  if (card.status === "REDEEMED") return { ok: false, error: "This gift card has already been added to a wallet." };
  if (card.status === "CANCELLED") return { ok: false, error: "This gift card has been cancelled. Please contact us if you think this is a mistake." };
  if (card.status === "EXPIRED" || card.expiresAt <= new Date()) return { ok: false, error: `This gift card expired on ${longDate(card.expiresAt)}.` };
  if (card.status !== "ACTIVE") return wrong();

  const done = await db.$transaction(async (tx) => {
    const claimed = await tx.giftCard.updateMany({ where: { id: card.id, status: "ACTIVE" }, data: { status: "REDEEMED", redeemedById: userId, redeemedAt: new Date() } });
    if (claimed.count !== 1) return false;
    await creditWallet(userId, card.amountPaise, "GIFT_CARD", { giftCardId: card.id, note: `Gift card ending ${card.last4}` }, tx);
    return true;
  });
  if (!done) return { ok: false, error: "This gift card has already been added to a wallet." };
  await notifyWalletCredit(userId, card.amountPaise, `gift card ending ${card.last4}`);
  return { ok: true, amountPaise: card.amountPaise, last4: card.last4 };
}

/* ---------- Staff actions ---------- */

/** Goodwill / promotional card: no payment, active and sent at once. Returns the code (show it once). */
export async function issueGoodwillGiftCard(input: { amountPaise: number; recipientName: string; recipientPhone: string; message?: string | null; staffPhone: string }) {
  const months = await validityMonths();
  const now = new Date();
  const fresh = newCode();
  const card = await db.giftCard.create({
    data: {
      codeHash: fresh.codeHash, last4: fresh.last4, amountPaise: input.amountPaise, status: "ACTIVE",
      recipientName: input.recipientName, recipientPhone: input.recipientPhone, fromName: "Nutri Foodzee",
      message: input.message || null, sentAt: now, paidAt: null, expiresAt: addMonths(now, months), issuedBy: input.staffPhone,
    },
  });
  await sendCodeToRecipient(card, fresh.code);
  return { card, code: fresh.code };
}

/** Sends the card again with a NEW code (the old code stops working). Only active, unredeemed cards. */
export async function resendGiftCard(id: string) {
  const card = await db.giftCard.findUnique({ where: { id } });
  if (!card || card.status !== "ACTIVE") throw new Error("Only active, unredeemed gift cards can be resent");
  if (!card.recipientPhone) throw new Error("This gift card has no recipient mobile number");
  if (card.expiresAt <= new Date()) throw new Error("This gift card has expired");
  const fresh = newCode();
  const wasSent = !!card.sentAt;
  const months = await validityMonths();
  const now = new Date();
  const res = await db.giftCard.updateMany({
    where: { id, status: "ACTIVE" },
    // A scheduled card sent early starts its validity now; a card already sent keeps its expiry date.
    data: { codeHash: fresh.codeHash, last4: fresh.last4, sentAt: now, ...(wasSent ? {} : { expiresAt: addMonths(now, months) }) },
  });
  if (res.count !== 1) throw new Error("This gift card changed. Refresh and try again.");
  const updated = await db.giftCard.findUniqueOrThrow({ where: { id } });
  await sendCodeToRecipient(updated, fresh.code);
  return updated;
}

/**
 * Cancels an active, unredeemed card (e.g. the buyer asked for a refund). The money itself is
 * refunded by staff from the payment gateway dashboard; this only stops the code working.
 */
export async function cancelGiftCard(id: string) {
  const res = await db.giftCard.updateMany({ where: { id, status: "ACTIVE", redeemedAt: null }, data: { status: "CANCELLED" } });
  if (res.count !== 1) throw new Error("Only active gift cards that haven't been redeemed can be cancelled");
  return db.giftCard.findUniqueOrThrow({ where: { id } });
}

/* ---------- Scheduled job ---------- */

/** Sends scheduled cards that are due, expires unredeemed cards past their date, and drops abandoned unpaid ones. */
export async function runGiftCardJobs(now = new Date()) {
  const months = await validityMonths();
  let sent = 0;
  const due = await db.giftCard.findMany({ where: { status: "ACTIVE", sentAt: null, sendAt: { lte: now } }, take: 200 });
  for (const c of due) {
    const fresh = newCode();
    // Guarded: if two job runs overlap, only one sends.
    const claimed = await db.giftCard.updateMany({
      where: { id: c.id, status: "ACTIVE", sentAt: null },
      data: { codeHash: fresh.codeHash, last4: fresh.last4, sentAt: now, expiresAt: addMonths(now, months) },
    });
    if (claimed.count !== 1) continue;
    const card = await db.giftCard.findUniqueOrThrow({ where: { id: c.id } });
    await sendCodeToRecipient(card, fresh.code);
    await notifyBuyer(card, "sent");
    sent++;
  }
  const expired = await db.giftCard.updateMany({ where: { status: "ACTIVE", redeemedAt: null, expiresAt: { lte: now } }, data: { status: "EXPIRED" } });
  // Unpaid purchases left for a day are closed (no money was taken).
  const abandoned = await db.giftCard.updateMany({
    where: { status: "PENDING_PAYMENT", createdAt: { lt: new Date(now.getTime() - 24 * 3600_000) } },
    data: { status: "CANCELLED" },
  });
  return { sent, expired: expired.count, abandoned: abandoned.count };
}

/* ---------- Reporting ---------- */

/** Active, unredeemed gift cards: money owed to card holders. */
export async function outstandingGiftCards(tx: Prisma.TransactionClient | typeof db = db) {
  const r = await tx.giftCard.aggregate({ where: { status: "ACTIVE", redeemedAt: null }, _sum: { amountPaise: true }, _count: { _all: true } });
  return { amountPaise: r._sum.amountPaise ?? 0, count: r._count._all };
}

/** Gateway payment ids that paid for gift cards (so reconciliation doesn't treat them as orphans). */
export async function giftCardPaymentRefs(paymentIds: string[]) {
  if (!paymentIds.length) return new Set<string>();
  const rows = await db.giftCard.findMany({ where: { paymentRef: { in: paymentIds } }, select: { paymentRef: true } });
  return new Set(rows.map((r) => r.paymentRef!).filter(Boolean));
}
