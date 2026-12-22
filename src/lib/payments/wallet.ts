import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { notify } from "@/lib/messaging/notify";
import { rupees } from "@/lib/core/money";
import { siteUrl } from "@/lib/core/site";

type Tx = Prisma.TransactionClient | typeof db;

/**
 * Store wallet: real money held for the customer (gift cards, refunds), in paise.
 * The balance is the sum of the ledger; it can never go below zero.
 */
export async function walletBalance(userId: string, tx: Tx = db) {
  const r = await tx.walletEntry.aggregate({ where: { userId }, _sum: { amountPaise: true } });
  return Math.max(0, r._sum.amountPaise ?? 0);
}

/** Adds money to the wallet. `type` is GIFT_CARD | REFUND | SPEND_REVERSAL | ADJUST. */
export async function creditWallet(
  userId: string,
  amountPaise: number,
  type: "GIFT_CARD" | "REFUND" | "SPEND_REVERSAL" | "ADJUST",
  opts: { orderId?: string; giftCardId?: string; note?: string; createdBy?: string } = {},
  tx: Tx = db,
) {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw new Error("Wallet credit must be a positive amount");
  return tx.walletEntry.create({
    data: { userId, amountPaise, type, orderId: opts.orderId ?? null, giftCardId: opts.giftCardId ?? null, note: opts.note ?? null, createdBy: opts.createdBy ?? null },
  });
}

/**
 * Takes money out of the wallet (SPEND on an order, or a staff ADJUST/EXPIRE). Must run inside a
 * transaction so the balance check and the debit can't race; throws WALLET_INSUFFICIENT otherwise.
 */
export async function debitWallet(
  tx: Prisma.TransactionClient,
  userId: string,
  amountPaise: number,
  type: "SPEND" | "ADJUST" | "EXPIRE",
  opts: { orderId?: string; note?: string; createdBy?: string } = {},
) {
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw new Error("Wallet debit must be a positive amount");
  await lockUser(tx, userId);
  const balance = await walletBalance(userId, tx);
  if (balance < amountPaise) throw new Error("WALLET_INSUFFICIENT");
  return tx.walletEntry.create({
    data: { userId, amountPaise: -amountPaise, type, orderId: opts.orderId ?? null, note: opts.note ?? null, createdBy: opts.createdBy ?? null },
  });
}

/* ---------- Added for gift cards and wallet checkout ---------- */

export const WALLET_TYPE_LABEL: Record<string, string> = {
  GIFT_CARD: "Gift card redeemed",
  REFUND: "Refund",
  SPEND: "Used on an order",
  SPEND_REVERSAL: "Returned from a cancelled order",
  ADJUST: "Adjustment by our team",
  EXPIRE: "Expired",
};

/** Latest wallet entries for a customer, newest first. */
export function walletLedger(userId: string, take = 20) {
  return db.walletEntry.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take });
}

/** Everything held in customer wallets (a liability for the accounts), in paise. */
export async function totalWalletBalances(tx: Tx = db) {
  const r = await tx.walletEntry.aggregate({ _sum: { amountPaise: true } });
  return Math.max(0, r._sum.amountPaise ?? 0);
}

/**
 * Puts back wallet money spent on an order that was cancelled before it was paid. Works out what is
 * still outstanding (SPEND minus earlier SPEND_REVERSAL for this order), so calling it twice never
 * returns the money twice. Returns the amount credited (0 when nothing was outstanding).
 */
export async function reverseWalletSpend(tx: Prisma.TransactionClient, userId: string, orderId: string, note: string) {
  const r = await tx.walletEntry.aggregate({ where: { orderId, userId, type: { in: ["SPEND", "SPEND_REVERSAL"] } }, _sum: { amountPaise: true } });
  const outstanding = -(r._sum.amountPaise ?? 0);
  if (outstanding <= 0) return 0;
  await creditWallet(userId, outstanding, "SPEND_REVERSAL", { orderId, note }, tx);
  return outstanding;
}

/** WhatsApp to the customer after money is added to their wallet (template wallet_credit). Never throws. */
export async function notifyWalletCredit(userId: string, amountPaise: number, reason: string) {
  try {
    const u = await db.user.findUnique({ where: { id: userId }, select: { phone: true } });
    if (!u) return;
    const balance = await walletBalance(userId);
    await notify("WHATSAPP", u.phone, "wallet_credit",
      `${rupees(amountPaise, { decimals: true })} has been added to your Nutri Foodzee wallet (${reason}). Your balance is ${rupees(balance, { decimals: true })}. Use it at checkout: ${siteUrl()}/account#wallet`);
  } catch (e) {
    console.error("wallet credit message failed", e);
  }
}

/**
 * Locks the customer's row for the rest of the transaction (a no-op write), so two checkouts at the same
 * moment can't both spend the same wallet money or points (on Postgres both would read the old balance).
 */
export async function lockUser(tx: Prisma.TransactionClient, userId: string) {
  await tx.user.update({ where: { id: userId }, data: { failedLogins: { increment: 0 } }, select: { id: true } });
}

/**
 * Moves wallet money spent on one order to another (order split or merge), as a SPEND_REVERSAL on the
 * old order and a SPEND on the new one: the balance doesn't change, but a later cancel returns the
 * money from the order that now carries it.
 */
export async function moveWalletSpend(tx: Prisma.TransactionClient, userId: string, fromOrderId: string, toOrderId: string, amountPaise: number, note: string) {
  if (!(amountPaise > 0)) return;
  await tx.walletEntry.create({ data: { userId, amountPaise, type: "SPEND_REVERSAL", orderId: fromOrderId, note } });
  await tx.walletEntry.create({ data: { userId, amountPaise: -amountPaise, type: "SPEND", orderId: toOrderId, note } });
}
