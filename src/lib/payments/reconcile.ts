import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { istStart } from "@/lib/finance/reports";
import { gatewayChargePaise } from "@/lib/orders/codRisk";

/**
 * Payment reconciliation: checks every gateway payout (Settlement) against the payments and
 * refunds linked to it, lists money not yet paid out, and flags orders whose payment records
 * don't line up. COD cash remitted by the courier is stored the same way (gateway "COD"), so one
 * set of screens covers both.
 */

export const ONLINE_GATEWAYS = ["RAZORPAY", "TEST"];
/** Order statuses where the courier has collected COD cash (delivered, possibly being returned). */
export const COD_COLLECTED_STATUSES = ["DELIVERED", "RETURN_REQUESTED"];
const PAID_STATUSES = ["PAID", "REFUND_PENDING", "REFUNDED"];
const DAY = 86_400_000;

export const ageDays = (d: Date, now = new Date()) => Math.max(0, Math.floor((now.getTime() - d.getTime()) / DAY));
export const codPaymentId = (orderNumber: string) => `cod_${orderNumber}`;

/** Dev gateway: 2% fee plus 18% GST on the fee, like a typical UPI/card MDR. */
export function simulatedFee(amountPaise: number) {
  const feePaise = Math.round(amountPaise * 0.02);
  return { feePaise, taxPaise: Math.round(feePaise * 0.18) };
}

type Line = { kind: string; amountPaise: number; feePaise: number; taxPaise: number };
type SettlementLike = { gateway: string; amountPaise: number; feesPaise: number; taxPaise: number };

/** Expected payout = payments − fees − GST on fees − refunds. */
export function settlementMath(s: SettlementLike, lines: Line[]) {
  const pays = lines.filter((l) => l.kind === "PAYMENT");
  const refundsList = lines.filter((l) => l.kind === "REFUND");
  const gross = pays.reduce((a, l) => a + l.amountPaise, 0);
  const fees = lines.reduce((a, l) => a + l.feePaise, 0);
  const tax = lines.reduce((a, l) => a + l.taxPaise, 0);
  const refunds = refundsList.reduce((a, l) => a + l.amountPaise, 0);
  const expected = gross - fees - tax - refunds;
  const diff = s.amountPaise - expected;
  let status: "PENDING" | "MATCHED" | "MISMATCH";
  let note: string;
  if (lines.length === 0) {
    status = "PENDING";
    note = s.gateway === "RAZORPAY"
      ? "No payments linked to this payout yet. Use “Sync from Razorpay” to fetch its line items."
      : "No payments are linked to this payout.";
  } else if (diff === 0) {
    status = "MATCHED";
    note = `Payout equals ${pays.length} payment${pays.length === 1 ? "" : "s"}${s.gateway === "COD" ? "" : " less fees and GST"}${refundsList.length ? ` less ${refundsList.length} refund${refundsList.length === 1 ? "" : "s"}` : ""}.`;
  } else {
    status = "MISMATCH";
    note = `Received ${rupees(s.amountPaise, { decimals: true })} but expected ${rupees(expected, { decimals: true })} — ${diff < 0 ? "short" : "over"} by ${rupees(Math.abs(diff), { decimals: true })}.`;
    if (s.gateway === "COD") note += " The courier may have deducted COD or freight charges, or an order is missing from the list.";
    else if (s.feesPaise + s.taxPaise > 0 && s.feesPaise + s.taxPaise !== fees + tax) {
      note += ` The payout's own fee total (${rupees(s.feesPaise + s.taxPaise, { decimals: true })}) differs from the payments' fees (${rupees(fees + tax, { decimals: true })}).`;
    } else note += " Check for adjustments, holds or payments not yet synced.";
  }
  return { gross, fees, tax, refunds, expected, diff, status, note, count: lines.length };
}

/** Recomputes and saves the status of the given settlements (all when no ids are passed). */
export async function reconcileSettlements(ids?: string[]) {
  const list = await db.settlement.findMany({ where: ids ? { id: { in: ids } } : {}, include: { payments: true } });
  let mismatched = 0;
  for (const s of list) {
    const m = settlementMath(s, s.payments);
    if (m.status === "MISMATCH") mismatched++;
    if (m.status !== s.status || m.note !== s.note) await db.settlement.update({ where: { id: s.id }, data: { status: m.status, note: m.note } });
  }
  return { checked: list.length, mismatched };
}

/** Test gateway (development, no Razorpay keys): records the simulated payment with a fee. */
export async function recordTestPayment(orderId: string, paymentId: string, amountPaise: number) {
  try {
    await db.gatewayPayment.upsert({
      where: { paymentId },
      create: { gateway: "TEST", paymentId, kind: "PAYMENT", orderId, amountPaise, ...simulatedFee(amountPaise), method: "upi", status: "captured", capturedAt: new Date() },
      update: {},
    });
  } catch (e) {
    console.error("test gateway payment record failed", e);
  }
}

/** Development only: bundles every unsettled TEST payment/refund into one payout. */
export async function simulateTestSettlement(shortPaise = 0) {
  const lines = await db.gatewayPayment.findMany({ where: { gateway: "TEST", settlementId: null, capturedAt: { lte: new Date() } } });
  if (!lines.length) throw new Error("There are no unsettled test payments. Pay for an order with the test payment screen first.");
  const m = settlementMath({ gateway: "TEST", amountPaise: 0, feesPaise: 0, taxPaise: 0 }, lines);
  const stamp = Date.now();
  const s = await db.$transaction(async (tx) => {
    const s = await tx.settlement.create({
      data: {
        gateway: "TEST", settlementId: `setl_test_${stamp}`, amountPaise: m.expected - shortPaise, feesPaise: m.fees, taxPaise: m.tax,
        utr: `TESTUTR${String(stamp).slice(-8)}`, settledAt: new Date(),
      },
    });
    await tx.gatewayPayment.updateMany({ where: { id: { in: lines.map((l) => l.id) } }, data: { settlementId: s.id } });
    return s;
  });
  await reconcileSettlements([s.id]);
  return { settlement: s, count: lines.length, amountPaise: s.amountPaise };
}

/** Splits "MC-1001, MC-1002\nMC-1003" into unique order numbers. */
export const parseOrderNumbers = (text: string) => [...new Set(text.split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))];

/**
 * Records cash the courier paid over for delivered COD orders. Stored as a Settlement (gateway COD)
 * with one GatewayPayment per order (paymentId cod_<order number>). Throws plain-English errors.
 */
export async function recordCodRemittance(input: { date: Date; amountPaise: number; utr: string; orderNumbers: string[]; courier?: string; actor: string }) {
  const { date, amountPaise, utr, actor } = input;
  const orderNumbers = parseOrderNumbers(input.orderNumbers.join(" "));
  if (!orderNumbers.length) throw new Error("List at least one order number covered by this remittance");
  if (orderNumbers.length > 500) throw new Error("Record at most 500 orders per remittance");
  const settlementId = `cod_${utr.replace(/\s+/g, "").toUpperCase()}`;
  if (await db.settlement.findUnique({ where: { settlementId } })) throw new Error(`A remittance with UTR ${utr} is already recorded`);

  const orders = await db.order.findMany({
    where: { number: { in: orderNumbers } },
    select: { id: true, number: true, paymentMethod: true, status: true, totalPaise: true, amountPaidPaise: true, deliveredAt: true, updatedAt: true, gatewayPayments: { select: { paymentId: true } } },
  });
  const found = new Set(orders.map((o) => o.number));
  const missing = orderNumbers.filter((n) => !found.has(n));
  if (missing.length) throw new Error(`Order${missing.length > 1 ? "s" : ""} not found: ${missing.slice(0, 8).join(", ")}`);
  const notCod = orders.filter((o) => o.paymentMethod !== "COD");
  if (notCod.length) throw new Error(`Not cash-on-delivery: ${notCod.map((o) => o.number).slice(0, 8).join(", ")}`);
  const notDelivered = orders.filter((o) => !COD_COLLECTED_STATUSES.includes(o.status));
  if (notDelivered.length) throw new Error(`Not marked delivered yet: ${notDelivered.map((o) => `${o.number} (${o.status.toLowerCase().replace(/_/g, " ")})`).slice(0, 8).join(", ")}`);
  const already = orders.filter((o) => o.gatewayPayments.some((p) => p.paymentId === codPaymentId(o.number)));
  if (already.length) throw new Error(`Cash already recorded as received for: ${already.map((o) => o.number).slice(0, 8).join(", ")}`);

  const s = await db.$transaction(async (tx) => {
    const s = await tx.settlement.create({ data: { gateway: "COD", settlementId, amountPaise, utr, settledAt: date } });
    for (const o of orders) {
      await tx.gatewayPayment.create({
        data: {
          // Partial COD: the courier only collected the balance (the advance was paid online).
          gateway: "COD", paymentId: codPaymentId(o.number), kind: "PAYMENT", orderId: o.id, amountPaise: Math.max(0, o.totalPaise - o.amountPaidPaise),
          method: "cod", status: "captured", capturedAt: o.deliveredAt ?? o.updatedAt, settlementId: s.id,
        },
      });
      await tx.orderEvent.create({
        data: { orderId: o.id, status: o.status, actor, note: `COD cash received from ${input.courier || "courier"} (UTR ${utr})` },
      });
    }
    return s;
  });
  await reconcileSettlements([s.id]);
  return db.settlement.findUniqueOrThrow({ where: { id: s.id } });
}

/* ---------- Dashboard data ---------- */

export type Period = { from: string; to: string };
export const periodBounds = (r: Period) => ({ gte: istStart(r.from), lt: new Date(istStart(r.to).getTime() + DAY) });

export async function loadPaymentsDashboard(r: Period) {
  const when = periodBounds(r);
  const now = new Date();

  const [periodLines, settlements, unsettled, codPendingOrders, paidNoRecord, mismatchedAmounts, orphanCandidates] = await Promise.all([
    db.gatewayPayment.findMany({ where: { gateway: { in: ONLINE_GATEWAYS }, capturedAt: when } }),
    db.settlement.findMany({
      where: { settledAt: when },
      include: { payments: { include: { order: { select: { id: true, number: true, totalPaise: true } } }, orderBy: { capturedAt: "asc" } } },
      orderBy: { settledAt: "desc" },
      take: 200,
    }),
    db.gatewayPayment.findMany({
      where: { gateway: { in: ONLINE_GATEWAYS }, settlementId: null },
      include: { order: { select: { id: true, number: true } } },
      orderBy: { capturedAt: "asc" },
      take: 500,
    }),
    db.order.findMany({
      where: { paymentMethod: "COD", status: { in: COD_COLLECTED_STATUSES }, gatewayPayments: { none: { gateway: "COD" } } },
      select: { id: true, number: true, shipName: true, totalPaise: true, amountPaidPaise: true, courier: true, awb: true, deliveredAt: true, updatedAt: true },
      orderBy: { updatedAt: "asc" },
      take: 500,
    }),
    db.order.findMany({
      where: { paymentMethod: "ONLINE", paymentStatus: { in: PAID_STATUSES }, createdAt: when, gatewayPayments: { none: { kind: "PAYMENT" } } },
      select: { id: true, number: true, totalPaise: true, paymentRef: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    db.gatewayPayment.findMany({
      where: { kind: "PAYMENT", orderId: { not: null } },
      select: { id: true, paymentId: true, gateway: true, amountPaise: true, capturedAt: true, order: { select: { id: true, number: true, totalPaise: true, paymentMethod: true, codAdvancePaise: true, amountPaidPaise: true, walletPaise: true } } },
    }),
    db.gatewayPayment.findMany({
      where: { kind: "PAYMENT", orderId: null, gateway: { in: ONLINE_GATEWAYS } },
      select: { id: true, paymentId: true, amountPaise: true, capturedAt: true },
      orderBy: { capturedAt: "desc" },
      take: 300,
    }),
  ]);

  // Gift card sales are gateway payments with no order: they are known by GiftCard.paymentRef, so they aren't orphans.
  const giftRefs = orphanCandidates.length
    ? new Set((await db.giftCard.findMany({ where: { paymentRef: { in: orphanCandidates.map((p) => p.paymentId) } }, select: { paymentRef: true } })).map((g) => g.paymentRef))
    : new Set<string | null>();
  const orphanPayments = orphanCandidates.filter((p) => !giftRefs.has(p.paymentId));

  const pays = periodLines.filter((l) => l.kind === "PAYMENT");
  const refundLines = periodLines.filter((l) => l.kind === "REFUND");
  const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);

  const settlementRows = settlements.map((s) => ({ ...s, math: settlementMath(s, s.payments) }));
  const online = settlementRows.filter((s) => s.gateway !== "COD");
  const cod = settlementRows.filter((s) => s.gateway === "COD");

  const unsettledRows = unsettled.map((p) => ({ ...p, age: ageDays(p.capturedAt, now), net: p.kind === "REFUND" ? -(p.amountPaise + p.feePaise + p.taxPaise) : p.amountPaise - p.feePaise - p.taxPaise }));
  const codPending = codPendingOrders.map((o) => ({ ...o, since: o.deliveredAt ?? o.updatedAt, age: ageDays(o.deliveredAt ?? o.updatedAt, now) }));

  // Expected amount: partial-COD advance online, the balance for courier cash, else the order total.
  const expectedFor = (p: (typeof mismatchedAmounts)[number]) =>
    p.gateway === "COD" ? p.order!.totalPaise - p.order!.amountPaidPaise : gatewayChargePaise(p.order!);
  const amountDiffs = mismatchedAmounts
    .filter((p) => p.order && p.amountPaise !== expectedFor(p))
    .map((p) => ({ ...p, diff: p.amountPaise - expectedFor(p) }));

  return {
    summary: {
      collectedOnline: sum(pays, (p) => p.amountPaise),
      paymentsCount: pays.length,
      fees: sum(periodLines, (p) => p.feePaise),
      feeTax: sum(periodLines, (p) => p.taxPaise),
      refunds: sum(refundLines, (p) => p.amountPaise),
      refundsCount: refundLines.length,
      netSettled: sum(online, (s) => s.amountPaise),
      settlementsCount: online.length,
      pendingSettlement: sum(unsettledRows, (p) => p.net),
      pendingCount: unsettledRows.length,
      codToCollect: sum(codPending, (o) => o.totalPaise - o.amountPaidPaise),
      codToCollectCount: codPending.length,
      codRemitted: sum(cod, (s) => s.amountPaise),
    },
    settlements: settlementRows,
    unsettled: unsettledRows,
    codPending,
    exceptions: {
      mismatches: settlementRows.filter((s) => s.math.status === "MISMATCH"),
      paidNoRecord,
      amountDiffs,
      orphanPayments,
    },
  };
}
