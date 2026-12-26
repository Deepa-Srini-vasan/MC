import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { rupees } from "@/lib/core/money";
import { orderBalance, B2B_PAYMENT_LABEL } from "@/lib/b2b/b2b";
import { orderBoxNames } from "@/lib/catalog/bundles";
import { parseOffersApplied } from "@/lib/marketing/offers";
import { describeUtm } from "@/lib/marketing/utm";
import { codBalancePaise } from "@/lib/orders/codRisk";
import { ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { CANCEL_REASON_LABEL, CANCELLED_BY_LABEL } from "@/lib/orders/orderSelfServiceRules";
import { PRIORITY_LABEL } from "@/lib/orders/orderTagStyle";
import { paymentStatusLabel } from "@/lib/orders/paymentStatus";
import type { FieldKey, PrintOrder } from "@/lib/orders/orderPrint";
import { orderSlotLabel } from "@/lib/shipping/localBooking";
import { amountReceived } from "../../(panel)/orders/helpers";
import { CHANNEL_LABEL, PAYMENT_METHOD_LABEL, SOURCE_LABEL } from "../../(panel)/orders/filters";

const IST = "Asia/Kolkata";
const day = (d: Date | null) => d?.toLocaleDateString("en-IN", { timeZone: IST, day: "2-digit", month: "short", year: "numeric" }) ?? "";
const time = (d: Date) => d.toLocaleString("en-IN", { timeZone: IST, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const inr = (p: number) => rupees(p, { decimals: true });
const kg = (g: number) => (g >= 1000 ? `${(g / 1000).toLocaleString("en-IN", { maximumFractionDigits: 2 })} kg` : `${g} g`);
const joined = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(", ");

/** Everything staff may print about these orders. The rider's delivery code is left out on purpose: only the customer has it. */
export async function printOrders(where: Prisma.OrderWhereInput, orderBy: Prisma.OrderOrderByWithRelationInput[] | undefined, take: number): Promise<PrintOrder[]> {
  const rows = await db.order.findMany({
    where, orderBy, take,
    include: {
      user: { select: { email: true } },
      business: { select: { businessName: true } },
      creditNotes: { select: { totalPaise: true } },
      items: { include: { variant: { select: { weightGrams: true, product: { select: { imageUrl: true, imageColor: true } } } }, allocations: { include: { batch: { select: { batchNo: true, expiryDate: true } } } } } },
      tags: { orderBy: { createdAt: "asc" }, select: { tag: { select: { name: true } } } },
      events: { orderBy: { createdAt: "asc" } },
    },
  });
  const riderIds = [...new Set(rows.map((o) => o.riderId).filter((x): x is string => !!x))];
  const riders = new Map((riderIds.length ? await db.user.findMany({ where: { id: { in: riderIds } }, select: { id: true, name: true, phone: true } }) : []).map((r) => [r.id, r.name || r.phone]));

  return Promise.all(rows.map(async (o): Promise<PrintOrder> => {
    const boxes = await orderBoxNames(o);
    const closed = ["CANCELLED", "REFUNDED", "RTO"].includes(o.status);
    const received = amountReceived(o);
    const toCollect = closed || o.paymentStatus === "PAID" ? 0 : o.paymentMethod === "COD" ? codBalancePaise(o) : orderBalance(o);
    const units = o.items.reduce((s, i) => s + i.qty, 0);
    const offers = parseOffersApplied(o.offersApplied).filter((x) => x.discountPaise > 0);
    const otherDiscount = o.discountPaise - o.offerDiscountPaise;
    const money: Partial<Record<FieldKey, number>> = {
      subtotal: o.subtotalPaise, discount: o.discountPaise + o.pointsValuePaise, shipping: o.shippingPaise, codFee: o.codFeePaise,
      gst: o.taxPaise, total: o.totalPaise, received, toCollect, refunded: o.refundedPaise,
    };
    const values: Record<FieldKey, string> = {
      number: o.number, date: time(o.createdAt), status: ORDER_STATUS_LABEL[o.status] ?? o.status,
      channel: CHANNEL_LABEL[o.channel] ?? o.channel, source: SOURCE_LABEL[o.source] ?? o.source, enteredBy: o.createdBy ?? "",
      priority: joined(PRIORITY_LABEL[o.priority] ?? "Normal", o.express && "Express delivery"), tags: o.tags.map((t) => t.tag.name).join(", "),
      products: o.items.map((i) => `${i.qty} × ${i.productName} (${i.variantLabel})`).join("\n"),
      units: String(units), weight: kg(o.items.reduce((s, i) => s + i.qty * i.variant.weightGrams, 0)),
      campaign: joined(describeUtm(o), o.landingRef),
      customer: o.shipName, phone: o.shipPhone, email: o.user.email ?? "", business: o.business?.businessName ?? "", gstin: o.gstin ?? "", poNumber: o.poNumber ?? "",
      address: joined(o.shipLine1, o.shipLine2), city: o.shipCity, state: o.shipState, pincode: o.shipPincode,
      delivery: o.deliveryMode === "LOCAL" ? "Own delivery" : "Courier", slot: orderSlotLabel(o) ?? "", rider: (o.riderId && riders.get(o.riderId)) || "",
      courier: o.courier ?? "", awb: o.awb ?? "", shippedAt: day(o.shippedAt), deliveredAt: day(o.deliveredAt),
      deliveryProblem: joined(o.ndrReason, o.rtoReason && `Returned: ${o.rtoReason}`),
      payMethod: PAYMENT_METHOD_LABEL[o.paymentMethod] ?? B2B_PAYMENT_LABEL[o.paymentMethod] ?? o.paymentMethod, payStatus: paymentStatusLabel(o.paymentStatus),
      payRef: o.paymentRef ?? "", coupon: o.couponCode ?? "", dueDate: day(o.dueDate),
      subtotal: inr(o.subtotalPaise), discount: money.discount ? inr(money.discount) : "", shipping: o.shippingPaise ? inr(o.shippingPaise) : "Free", codFee: o.codFeePaise ? inr(o.codFeePaise) : "",
      gst: inr(o.taxPaise), total: inr(o.totalPaise), received: inr(received), toCollect: toCollect ? inr(toCollect) : "", refunded: o.refundedPaise ? inr(o.refundedPaise) : "",
      giftWrap: o.giftWrap ? "Yes" : "", giftMessage: o.giftMessage ?? "", giftFrom: o.giftFrom ?? "", notes: o.notes ?? "",
      cancel: o.cancelReason || o.cancelledBy ? joined(o.cancelReason && (CANCEL_REASON_LABEL[o.cancelReason] ?? o.cancelReason), o.cancelNote, o.cancelledBy && `by ${CANCELLED_BY_LABEL[o.cancelledBy] ?? o.cancelledBy}`) : "",
      irn: o.irn ?? "", eway: o.ewayBillNo ?? (o.needsEwayBill ? "Needed, not entered yet" : ""),
    };
    const minus = (p: number) => `−${inr(p)}`;
    return {
      id: o.id, number: o.number, gift: o.giftWrap || !!o.giftMessage || !!o.giftFrom, priority: o.priority, express: o.express,
      values, paise: money as Record<string, number>,
      items: o.items.map((i) => ({
        name: i.productName, pack: i.variantLabel, sku: i.sku, hsn: i.hsnCode,
        batch: i.allocations.map((a) => (i.allocations.length > 1 ? `${a.batch.batchNo} × ${a.qty}` : a.batch.batchNo)).join("\n"),
        expiry: i.allocations.map((a) => day(a.batch.expiryDate)).join("\n"),
        mrp: inr(i.mrpPaise), price: inr(i.unitPaise), qty: i.qty, gst: `${i.gstRatePct}%`, weight: kg(i.qty * i.variant.weightGrams), amount: inr(i.linePaise),
        free: i.isFreeGift, box: i.bundleKey ? boxes.get(i.bundleKey) ?? "Box" : "", ...i.variant.product,
      })),
      amounts: [
        { label: "Goods total", value: inr(o.subtotalPaise) },
        ...offers.map((x) => ({ label: x.type === "BOX" ? `Box saving: ${x.label}` : `Offer: ${x.label}`, value: minus(x.discountPaise) })),
        ...(otherDiscount > 0 ? [{ label: `Discount${o.couponCode ? ` (${o.couponCode})` : ""}`, value: minus(otherDiscount) }] : []),
        ...(o.pointsValuePaise > 0 ? [{ label: "Loyalty points", value: minus(o.pointsValuePaise) }] : []),
        { label: "Shipping", value: o.shippingPaise ? inr(o.shippingPaise) : "Free" },
        ...(o.codFeePaise > 0 ? [{ label: "COD fee", value: inr(o.codFeePaise) }] : []),
        ...(o.giftWrap ? [{ label: "Gift wrap", value: o.giftWrapPaise ? inr(o.giftWrapPaise) : "Free" }] : []),
        { label: "Order total", value: inr(o.totalPaise), strong: true },
        { label: "GST included", value: inr(o.taxPaise) },
        ...(o.walletPaise > 0 ? [{ label: "Paid from store wallet", value: inr(o.walletPaise) }] : []),
        { label: "Money received", value: inr(received) },
        ...(toCollect > 0 ? [{ label: o.paymentMethod === "COD" ? "Collect on delivery" : "Still to collect", value: inr(toCollect), strong: true }] : []),
        ...(o.refundedPaise > 0 ? [{ label: "Refunded", value: inr(o.refundedPaise) }] : []),
      ],
      history: o.events.map((e) => ({ at: time(e.createdAt), status: ORDER_STATUS_LABEL[e.status] ?? e.status, note: e.note ?? "", by: e.actor })),
    };
  }));
}
