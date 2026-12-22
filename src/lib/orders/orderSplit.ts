import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { itemNetAmounts, orderTaxLines } from "@/lib/finance/tax";
import { nextOrderNumber } from "@/lib/orders/orders";
import { mergeMoney, mergeProblem, movedLinePaise, movedNet, splitMoney, splitPickProblem, splitProblem, type OrderForRules } from "@/lib/orders/orderSplitRules";
import { parseOffersApplied } from "@/lib/marketing/offers";
import { moveWalletSpend } from "@/lib/payments/wallet";

/** Order split and merge (rules and the money maths are in orderSplitRules.ts). */
export class SplitError extends Error {}

const orderInclude = {
  items: { include: { allocations: { include: { batch: { select: { batchNo: true } } } } } },
  _count: { select: { returns: true, creditNotes: true } },
} satisfies Prisma.OrderInclude;
type Loaded = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

async function forRules(tx: Prisma.TransactionClient, o: Loaded): Promise<OrderForRules> {
  const affiliate = !!(await tx.affiliateCommission.findUnique({ where: { orderId: o.id }, select: { id: true } }));
  return { ...o, returns: o._count.returns, creditNotes: o._count.creditNotes, affiliate };
}

async function taxOf(tx: Prisma.TransactionClient, orderId: string, gst: number) {
  const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
  return orderTaxLines(o, gst).totals.tax;
}

/**
 * Moves the chosen units to a new order. picks: item id → units to move. Returns the new order's number.
 * Stock stays reserved: the batch allocations move with the units.
 */
export async function splitOrder(orderId: string, picks: Record<string, number>, actor: string) {
  const gst = (await getSettings()).shippingGstPct;
  return db.$transaction(async (tx) => {
    const o = await tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
    if (!o) throw new SplitError("That order no longer exists");
    const problem = splitProblem(await forRules(tx, o));
    if (problem) throw new SplitError(problem);
    const lines = o.items.map((i) => ({ itemId: i.id, qty: i.qty, moveQty: picks[i.id] ?? 0, unitPaise: i.unitPaise, linePaise: i.linePaise, isFreeGift: i.isFreeGift, bundleKey: i.bundleKey }));
    const pickProblem = splitPickProblem(lines);
    if (pickProblem) throw new SplitError(pickProblem);

    const nets = itemNetAmounts(o);
    let movedSubtotal = 0, movedNetTotal = 0;
    const plan = o.items.map((item, idx) => {
      const moveQty = picks[item.id] ?? 0;
      if (!moveQty) return null;
      const line = movedLinePaise({ qty: item.qty, moveQty, unitPaise: item.unitPaise, linePaise: item.linePaise });
      const net = moveQty === item.qty ? nets[idx] : movedNet(nets[idx], item.linePaise, line);
      movedSubtotal += line;
      movedNetTotal += net;
      return { item, moveQty, line };
    }).filter((x): x is NonNullable<typeof x> => !!x);

    const money = splitMoney({ totalPaise: o.totalPaise, amountPaidPaise: o.amountPaidPaise, walletPaise: o.walletPaise, paid: o.paymentStatus === "PAID" }, { subtotal: movedSubtotal, net: movedNetTotal });
    const number = await nextOrderNumber(tx);
    const child = await tx.order.create({
      data: {
        number, userId: o.userId, status: o.status, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, paymentRef: o.paymentRef,
        shipName: o.shipName, shipPhone: o.shipPhone, shipLine1: o.shipLine1, shipLine2: o.shipLine2, shipCity: o.shipCity, shipState: o.shipState, shipPincode: o.shipPincode,
        gstin: o.gstin, channel: o.channel, source: o.source, createdBy: actor, riskScore: o.riskScore, riskFlags: o.riskFlags, priority: o.priority,
        // Business terms carry over (QA-133); the quote stays linked to the original order only.
        businessId: o.businessId, poNumber: o.poNumber, dueDate: o.dueDate, needsEwayBill: o.needsEwayBill,
        ...money.child, taxPaise: 0, shippingPaise: 0, codFeePaise: 0,
        notes: `Split from ${o.number}${o.couponCode ? ` (coupon ${o.couponCode} on the original order)` : ""}`,
        events: { create: { status: o.status, actor, note: `Split from ${o.number}: ${plan.map((p) => `${p.item.productName} ${p.item.variantLabel} × ${p.moveQty}`).join(", ")}` } },
      },
    });

    // Wallet money follows its share of the order, so cancelling either one returns the right amount.
    await moveWalletSpend(tx, o.userId, o.id, child.id, money.child.walletPaise, `Split: ${o.number} → ${number}`);

    for (const { item, moveQty, line } of plan) {
      if (moveQty === item.qty) {
        await tx.orderItem.update({ where: { id: item.id }, data: { orderId: child.id } });
        continue;
      }
      const moved = await tx.orderItem.create({
        data: {
          orderId: child.id, variantId: item.variantId, productName: item.productName, variantLabel: item.variantLabel, sku: item.sku, hsnCode: item.hsnCode,
          gstRatePct: item.gstRatePct, qty: moveQty, unitPaise: item.unitPaise, mrpPaise: item.mrpPaise, linePaise: line,
        },
      });
      await tx.orderItem.update({ where: { id: item.id }, data: { qty: item.qty - moveQty, linePaise: item.linePaise - line } });
      // Reserved batches follow the units: take from the last allocations first, splitting one if needed.
      let need = moveQty;
      for (const a of [...item.allocations].reverse()) {
        if (!need) break;
        const take = Math.min(need, a.qty);
        if (take === a.qty) await tx.batchAllocation.update({ where: { id: a.id }, data: { orderItemId: moved.id } });
        else {
          await tx.batchAllocation.update({ where: { id: a.id }, data: { qty: a.qty - take } });
          await tx.batchAllocation.create({ data: { orderItemId: moved.id, batchId: a.batchId, qty: take } });
        }
        need -= take;
      }
    }

    // What's left on the original: the moved discount comes off the order discount first, then off points.
    const childDiscount = money.child.discountPaise;
    const fromDiscount = Math.min(childDiscount, o.discountPaise);
    const discountPaise = o.discountPaise - fromDiscount;
    const pointsValuePaise = Math.max(0, o.pointsValuePaise - (childDiscount - fromDiscount));
    // Redeemed points move with their value share, so a cancel gives back each order's own points (not all twice).
    const movedPoints = o.pointsValuePaise > 0 ? Math.round((o.pointsRedeemed * (o.pointsValuePaise - pointsValuePaise)) / o.pointsValuePaise) : 0;
    if (movedPoints > 0) await tx.order.update({ where: { id: child.id }, data: { pointsRedeemed: movedPoints } });
    await tx.order.update({
      where: { id: o.id },
      data: {
        subtotalPaise: o.subtotalPaise - movedSubtotal, discountPaise, pointsValuePaise, pointsRedeemed: o.pointsRedeemed - movedPoints,
        offerDiscountPaise: Math.min(o.offerDiscountPaise, discountPaise),
        ...money.parent,
        events: { create: { status: o.status, actor, note: `Split: ${plan.map((p) => `${p.item.productName} ${p.item.variantLabel} × ${p.moveQty}`).join(", ")} moved to ${number}` } },
      },
    });
    await tx.order.update({ where: { id: child.id }, data: { taxPaise: await taxOf(tx, child.id, gst) } });
    await tx.order.update({ where: { id: o.id }, data: { taxPaise: await taxOf(tx, o.id, gst) } });
    return { number, childId: child.id, from: o.number, units: plan.reduce((s, p) => s + p.moveQty, 0), childTotal: money.child.totalPaise };
  });
}

/**
 * Merges unpaid COD orders into the oldest one. The others are closed as cancelled ("merged") with
 * nothing left on them, so they don't count as sales and nothing is sent to the customer.
 */
export async function mergeOrders(orderIds: string[], waive: boolean, actor: string) {
  const gst = (await getSettings()).shippingGstPct;
  return db.$transaction(async (tx) => {
    const orders = await tx.order.findMany({ where: { id: { in: [...new Set(orderIds)] } }, include: orderInclude, orderBy: { createdAt: "asc" } });
    if (orders.length !== new Set(orderIds).size) throw new SplitError("One of these orders no longer exists");
    const problem = mergeProblem(await Promise.all(orders.map((o) => forRules(tx, o))));
    if (problem) throw new SplitError(problem);
    const [target, ...rest] = orders;
    const m = mergeMoney(orders, waive);
    const offers = orders.flatMap((o) => parseOffersApplied(o.offersApplied));
    for (const o of rest) {
      await tx.orderItem.updateMany({ where: { orderId: o.id }, data: { orderId: target.id } });
      // Wallet spends move with the money, so cancelling the merged order returns all of it.
      await tx.walletEntry.updateMany({ where: { orderId: o.id, type: { in: ["SPEND", "SPEND_REVERSAL"] } }, data: { orderId: target.id } });
      await tx.order.update({
        where: { id: o.id },
        data: {
          status: "CANCELLED", cancelledBy: "STAFF", cancelReason: "MERGED", cancelNote: `Merged into ${target.number}`,
          subtotalPaise: 0, discountPaise: 0, shippingPaise: 0, codFeePaise: 0, totalPaise: 0, taxPaise: 0, amountPaidPaise: 0, walletPaise: 0,
          pointsRedeemed: 0, pointsValuePaise: 0, offerDiscountPaise: 0, offersApplied: null,
          events: { create: { status: "CANCELLED", actor, note: `Merged into ${target.number}: its items and amounts moved there` } },
        },
      });
    }
    const { waivedPaise, ...money } = m;
    await tx.order.update({
      where: { id: target.id },
      data: {
        ...money,
        offersApplied: offers.length ? JSON.stringify(offers) : null,
        notes: [target.notes, `Merged with ${rest.map((o) => o.number).join(", ")}`].filter(Boolean).join(" · ").slice(0, 1000),
        events: { create: { status: target.status, actor, note: `Merged ${rest.map((o) => o.number).join(", ")} into this order${waivedPaise ? ` · extra shipping/COD fees of ₹${(waivedPaise / 100).toFixed(2)} waived` : ""}` } },
      },
    });
    await tx.order.update({ where: { id: target.id }, data: { taxPaise: await taxOf(tx, target.id, gst) } });
    return { number: target.number, targetId: target.id, merged: rest.map((o) => o.number), waivedPaise, totalPaise: m.totalPaise };
  });
}

/** What the admin order page offers: can it be split, and which other orders can be merged into one parcel with it. */
export async function splitMergeOptions(orderId: string) {
  const o = await db.order.findUnique({ where: { id: orderId }, include: orderInclude });
  if (!o) return null;
  const me = await db.$transaction((tx) => forRules(tx, o));
  const split = splitProblem(me);
  const others = await db.order.findMany({
    where: { userId: o.userId, id: { not: o.id }, status: o.status, paymentMethod: "COD", createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
    include: orderInclude,
    orderBy: { createdAt: "asc" },
    take: 20,
  });
  const candidates = [];
  for (const c of others) {
    const r = await db.$transaction((tx) => forRules(tx, c));
    if (!mergeProblem([me, r])) candidates.push({ id: c.id, number: c.number, totalPaise: c.totalPaise, createdAt: c.createdAt, items: c.items.reduce((s, i) => s + i.qty, 0) });
  }
  const mergeSelf = mergeProblem([me, me]);
  return {
    splitProblem: split,
    items: o.items.map((i) => ({ id: i.id, name: `${i.productName} · ${i.variantLabel}`, qty: i.qty, linePaise: i.linePaise, locked: i.isFreeGift ? "Free gift" : i.bundleKey ? "Part of a box" : null })),
    // A merge needs this order itself to qualify (the pair check also needs a second order).
    mergeProblem: mergeSelf && !/same address|same customer|same status|at least two/.test(mergeSelf) ? mergeSelf : null,
    candidates,
  };
}
