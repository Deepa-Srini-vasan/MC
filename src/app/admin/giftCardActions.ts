"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { normalisePhone, requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { rupees } from "@/lib/core/money";
import { cancelGiftCard, checkAmount, cleanLine, issueGoodwillGiftCard, maskPhone, resendGiftCard } from "@/lib/payments/giftCards";
import { creditWallet, debitWallet, notifyWalletCredit, walletBalance } from "@/lib/payments/wallet";

type Result = { error?: string; ok?: string; code?: string } | undefined;

const MONEY_ROLES = ["ADMIN", "MANAGER"];
const MAX_ADJUST_PAISE = 5_000_000; // ₹50,000 per adjustment

async function guard(moneyRoleNeeded = false) {
  const u = await requireStaff("customers");
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  if (moneyRoleNeeded && !MONEY_ROLES.includes(u.role)) throw new Error("Only an admin or manager can do this");
  return u;
}
const fail = (e: unknown, fallback: string): Result => ({ error: e instanceof Error ? e.message : fallback });
/** "500" or "500.50" → paise; NaN when not a number. */
const toPaise = (v: FormDataEntryValue | null) => Math.round(Number(String(v ?? "").replace(/[₹,\s]/g, "")) * 100);

/** Goodwill / promotional gift card: no payment. The code is returned once so staff can read it out if WhatsApp fails. */
export async function issueGoodwill(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard(true);
    const amountPaise = toPaise(fd.get("amount"));
    const amountError = checkAmount(amountPaise);
    if (amountError) return { error: amountError };
    const recipientName = cleanLine(fd.get("recipientName"), 60);
    if (recipientName.length < 2) return { error: "Enter the recipient's name" };
    const recipientPhone = normalisePhone(String(fd.get("recipientPhone") ?? ""));
    if (!recipientPhone) return { error: "Enter a valid 10-digit mobile number" };
    const reason = cleanLine(fd.get("reason"), 200);
    if (reason.length < 5) return { error: "Enter the reason (at least 5 characters)" };
    const message = cleanLine(fd.get("message"), 200) || null;
    const { card, code } = await issueGoodwillGiftCard({ amountPaise, recipientName, recipientPhone, message, staffPhone: staff.phone });
    await logActivity(staff.phone, "customers", "issued a goodwill gift card", {
      target: `Gift card ending ${card.last4}`, targetId: card.id, detail: `${rupees(amountPaise)} to ${recipientName} (${maskPhone(recipientPhone)}) · ${reason}`,
    });
    revalidatePath("/admin/gift-cards");
    return { ok: `${rupees(amountPaise)} gift card sent to ${recipientName} on WhatsApp.`, code };
  } catch (e) {
    return fail(e, "Could not issue the gift card");
  }
}

/** Sends the card to the recipient again with a new code (the old code stops working). */
export async function resendCard(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard();
    const card = await resendGiftCard(String(fd.get("id") ?? ""));
    await logActivity(staff.phone, "customers", "resent a gift card", { target: `Gift card ending ${card.last4}`, targetId: card.id, detail: `New code sent to ${maskPhone(card.recipientPhone)}` });
    revalidatePath("/admin/gift-cards");
    return { ok: `Sent again with a new code ending ${card.last4}. The old code no longer works.` };
  } catch (e) {
    return fail(e, "Could not resend the gift card");
  }
}

/** Cancels an active, unredeemed card. The money is refunded from the payment gateway dashboard. */
export async function cancelCard(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard(true);
    const note = cleanLine(fd.get("note"), 200);
    if (note.length < 5) return { error: "Enter a note about the refund (at least 5 characters)" };
    const card = await cancelGiftCard(String(fd.get("id") ?? ""));
    await logActivity(staff.phone, "customers", "cancelled a gift card", {
      target: `Gift card ending ${card.last4}`, targetId: card.id,
      detail: `${rupees(card.amountPaise)}${card.paymentRef ? ` · payment ${card.paymentRef}` : " · goodwill (no payment)"} · ${note}`,
    });
    revalidatePath("/admin/gift-cards");
    return { ok: card.paymentRef ? `Cancelled. Refund ${rupees(card.amountPaise)} to the buyer from the payment gateway (payment ${card.paymentRef}).` : "Cancelled." };
  } catch (e) {
    return fail(e, "Could not cancel the gift card");
  }
}

/** Customer page: add to or take from a customer's wallet, with a reason. */
export async function adjustWallet(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard(true);
    const id = String(fd.get("id") ?? "");
    const c = id ? await db.user.findUnique({ where: { id }, select: { id: true, name: true, phone: true, role: true, deletedAt: true } }) : null;
    if (!c || c.role !== "CUSTOMER") return { error: "Customer not found" };
    if (c.deletedAt) return { error: "This customer deleted their account" };
    const direction = String(fd.get("direction") ?? "");
    const amountPaise = toPaise(fd.get("amount"));
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) return { error: "Enter an amount above ₹0" };
    if (amountPaise > MAX_ADJUST_PAISE) return { error: `Adjust at most ${rupees(MAX_ADJUST_PAISE)} at a time` };
    const reason = cleanLine(fd.get("reason"), 200);
    if (reason.length < 5) return { error: "Enter the reason (at least 5 characters)" };
    if (direction === "credit") {
      await creditWallet(c.id, amountPaise, "ADJUST", { note: reason, createdBy: staff.phone });
      await notifyWalletCredit(c.id, amountPaise, reason);
    } else if (direction === "debit") {
      try {
        await db.$transaction((tx) => debitWallet(tx, c.id, amountPaise, "ADJUST", { note: reason, createdBy: staff.phone }));
      } catch (e) {
        if (e instanceof Error && e.message === "WALLET_INSUFFICIENT") return { error: `The wallet only has ${rupees(await walletBalance(c.id), { decimals: true })}` };
        throw e;
      }
    } else return { error: "Choose add or take away" };
    await logActivity(staff.phone, "customers", direction === "credit" ? "added wallet money" : "took wallet money", {
      target: c.name ? `${c.name} (${c.phone})` : c.phone, targetId: c.id, detail: `${rupees(amountPaise, { decimals: true })} · ${reason}`,
    });
    revalidatePath(`/admin/customers/${c.id}`);
    return { ok: `${direction === "credit" ? "Added" : "Took away"} ${rupees(amountPaise, { decimals: true })}. Balance now ${rupees(await walletBalance(c.id), { decimals: true })}.` };
  } catch (e) {
    return fail(e, "Could not adjust the wallet");
  }
}
