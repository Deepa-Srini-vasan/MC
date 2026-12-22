import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { changeOrderStatus, NEXT_STATUSES } from "@/lib/orders/orders";
import { creditWallet, notifyWalletCredit } from "@/lib/payments/wallet";
import { CreditNoteError, issueRefundCreditNote, type CnReason } from "@/lib/finance/creditNotes";
import { refundThroughGateway } from "@/lib/payments/gatewayRefunds";
import { refundable, REFUND_METHODS, REFUND_NOTE_PREFIX, REFUND_NO_REFERENCE, refundMethodLabel } from "@/app/admin/(panel)/orders/helpers";

export type OrderRefundInput = {
  orderId: string;
  amountPaise: number;
  /** One of REFUND_METHODS. */
  method: string;
  reference: string;
  /** If the refund completes the order's refund, also move the order to Refunded (when its status allows). */
  moveStatus: boolean;
  /** Appended to the refund note on the order history, e.g. "for return RET-10001". */
  context?: string;
  /**
   * GST credit note for this refund, issued in the same transaction (see src/lib/finance/creditNotes.ts).
   * Default: issued, spread over the invoice (or the whole invoice for a cancelled order).
   * Returns pass the returned items so the note covers exactly those.
   */
  creditNote?: { issue?: boolean; reason?: CnReason; returnId?: string; items?: { orderItemId: string; qty: number }[]; includeShipping?: boolean };
};

export type OrderRefundResult = {
  error?: string;
  ok?: string;
  full?: boolean;
  moved?: boolean;
  creditNote?: string;
  /** The refund line written to the order history (for the staff activity log). */
  note?: string;
  orderNumber?: string;
};

class RefundRace extends Error {}

/**
 * Records money returned on an order: the history line, store-wallet credit (wallet money used on
 * the order always goes back to the wallet first), the GST credit note, and, when the refund is
 * complete, payment status REFUNDED / order status Refunded. One transaction; the refundedPaise
 * check makes a second identical call (double click, two staff, customer + staff) fail instead of
 * refunding twice. Used by the staff refund form, returns, and the customer's instant wallet refund
 * on cancel (src/lib/orders/orderSelfService.ts). Staff callers log the activity themselves.
 */
export async function applyOrderRefund(actor: string, i: OrderRefundInput): Promise<OrderRefundResult> {
  const { orderId: id, amountPaise: amount, method, moveStatus } = i;
  const reference = i.reference.trim().slice(0, 80);
  const order = await db.order.findUnique({ where: { id } });
  if (!order) return { error: "Order not found" };
  const max = refundable(order);
  if (max <= 0) return { error: "There's nothing left to refund on this order (no payment received, or already refunded in full)" };
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter the refund amount in rupees" };
  if (amount > max) return { error: `The refund can't be more than ${rupees(max, { decimals: true })} (amount received less earlier refunds)` };
  if (!(REFUND_METHODS as readonly string[]).includes(method)) return { error: "Choose how the money was returned" };

  // Store wallet money used on the order goes back to the wallet first, automatically; only the rest
  // uses the chosen method. "Already back" = wallet credits for this order (refunds and reversals).
  const back = await db.walletEntry.aggregate({ where: { orderId: id, userId: order.userId, type: { in: ["REFUND", "SPEND_REVERSAL"] }, amountPaise: { gt: 0 } }, _sum: { amountPaise: true } });
  const walletOwed = Math.max(0, order.walletPaise - (back._sum.amountPaise ?? 0));
  const walletPart = method === "WALLET" ? amount : Math.min(amount, walletOwed);
  const restPart = amount - walletPart;
  if (restPart > 0 && !reference && !REFUND_NO_REFERENCE.includes(method)) {
    return { error: walletPart > 0 ? `${rupees(walletPart, { decimals: true })} goes back to the store wallet; enter the UTR / transaction reference for the other ${rupees(restPart, { decimals: true })}` : "Enter the UTR / transaction reference for this refund" };
  }

  // "Back to card / UPI via gateway": the gateway refund is sent first, and its refund id becomes the reference.
  let autoRef = "";
  if (method === "GATEWAY_AUTO" && restPart > 0) {
    const g = await refundThroughGateway(order, restPart, `Refund on order ${order.number}${i.context ? ` (${i.context})` : ""}`);
    if (!g.ok) return { error: g.error };
    autoRef = `${g.refundId} (${g.gateway.toLowerCase()}, ${g.status.toLowerCase()})`;
  }

  const refunded = order.refundedPaise + amount;
  const full = refunded >= order.totalPaise || amount === max;
  const methodText = restPart === 0 ? refundMethodLabel("WALLET") : walletPart > 0 ? `${refundMethodLabel("WALLET")} ₹${(walletPart / 100).toFixed(2)} + ${refundMethodLabel(method)} ₹${(restPart / 100).toFixed(2)}` : refundMethodLabel(method);
  const shownRef = autoRef || reference;
  const note = `${REFUND_NOTE_PREFIX}${(amount / 100).toFixed(2)} by ${methodText}${shownRef ? ` (ref ${shownRef})` : ""}${full ? " · refunded in full" : " · partial refund"}${i.context ? ` · ${i.context}` : ""}`;
  const refundRef = restPart === 0 && !shownRef ? "wallet" : shownRef.split(" ")[0];

  // Refund, wallet credit and credit note together: all or nothing. The refundedPaise check stops a
  // double click (or two staff at once) from recording the same refund twice.
  let cnNumber: string | undefined;
  try {
    cnNumber = await db.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: { id, refundedPaise: order.refundedPaise },
        data: { refundedPaise: refunded, refundRef: [order.refundRef, refundRef].filter(Boolean).join(", ").slice(0, 300) || null },
      });
      if (claimed.count !== 1) throw new RefundRace();
      await tx.orderEvent.create({ data: { orderId: id, status: order.status, actor, note } });
      if (walletPart > 0) {
        await creditWallet(order.userId, walletPart, "REFUND", { orderId: id, note: `Refund on order ${order.number}${i.context ? ` (${i.context})` : ""}`, createdBy: actor }, tx);
      }
      if (i.creditNote?.issue === false) return undefined;
      const cn = await issueRefundCreditNote(tx, order, {
        amountPaise: amount, actor, note, reason: i.creditNote?.reason, returnId: i.creditNote?.returnId, items: i.creditNote?.items, includeShipping: i.creditNote?.includeShipping,
      });
      if (cn) await tx.orderEvent.create({ data: { orderId: id, status: order.status, actor, note: `GST credit note ${cn.number} issued for ${rupees(cn.totalPaise, { decimals: true })}` } });
      return cn?.number;
    });
  } catch (e) {
    // The money already went back through the gateway: leave a note so staff record it by hand, never twice.
    if (autoRef) await db.orderEvent.create({ data: { orderId: id, status: order.status, actor, note: `Gateway refund ${autoRef} of ₹${(restPart / 100).toFixed(2)} was SENT but could not be recorded (${e instanceof Error ? e.message : "error"}). Record it with method "Payment gateway (done by hand)" and this reference; do not send it again.` } }).catch(() => {});
    if (e instanceof RefundRace) return { error: `This order's refunds changed while you were saving.${autoRef ? ` The gateway refund ${autoRef} was sent; it's noted on the order history.` : ""} Reload the page and check before trying again.` };
    if (e instanceof CreditNoteError) return { error: `Refund not saved: ${e.message}${autoRef ? ` The gateway refund ${autoRef} was sent; it's noted on the order history.` : ""}` };
    throw e;
  }

  if (walletPart > 0) await notifyWalletCredit(order.userId, walletPart, `refund on order ${order.number}`);

  let moved = false;
  if (full) {
    if (moveStatus && NEXT_STATUSES[order.status]?.includes("REFUNDED")) {
      try {
        // changeOrderStatus also sets paymentStatus to REFUNDED and messages the customer.
        await changeOrderStatus(id, "REFUNDED", actor, { paymentStatus: "REFUNDED", note: "Refund completed" });
        moved = true;
      } catch {
        /* fall through to just marking the payment refunded */
      }
    }
    if (!moved) await db.order.update({ where: { id }, data: { paymentStatus: "REFUNDED" } });
  }
  return {
    ok: `Refund of ${rupees(amount, { decimals: true })} recorded${walletPart > 0 ? `${restPart > 0 ? `; ${rupees(walletPart, { decimals: true })} of it` : " and"} added to the customer's store wallet` : ""}${full ? ". Payment marked refunded" : ""}${moved ? " and order moved to Refunded" : ""}.${cnNumber ? ` Credit note ${cnNumber} issued.` : ""}`,
    full, moved, creditNote: cnNumber, note, orderNumber: order.number,
  };
}
