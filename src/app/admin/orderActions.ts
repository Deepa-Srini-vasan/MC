"use server";

import { isLocalPincode } from "@/lib/shipping/localBooking";
import { NO_ORDER_WORK, canRefund, canWorkOrders, refundLimitFor, refundLimitMessage } from "@/lib/orders/refundLimits";
import { getSettings } from "@/lib/core/settings";
import { deliveryModeChangeRefused } from "@/lib/shipping/localSlots";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { requireStaff, normalisePhone, isStaff } from "@/lib/auth/auth";
import { changeOrderStatus, createOrder, NEXT_STATUSES, ORDER_STATUS_LABEL } from "@/lib/orders/orders";
import { notifyOrderStatus } from "@/lib/messaging/notify";
import { checkPincode, INDIAN_STATES } from "@/lib/shipping/shipping";
import { quoteCart } from "@/lib/catalog/pricing";
import { logActivity } from "@/lib/core/audit";
import { rupees } from "@/lib/core/money";
import { ADDRESS_EDITABLE, CUSTOMER_MESSAGE_STATUSES } from "./(panel)/orders/helpers";
import { applyOrderRefund, type OrderRefundInput } from "@/lib/orders/refunds";
import { heldAsDuplicate } from "@/lib/orders/orderTags";

async function guard(area: string) {
  const u = await requireStaff(area);
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

const paise = (v: FormDataEntryValue | null) => Math.round(Number(String(v ?? "0").replace(/[^\d.]/g, "")) * 100);

export type FormResult = { error?: string; ok?: string };

const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Please check the details";

/* ---------- Bulk status moves from the orders list ---------- */

const BULK_TARGETS: Record<string, { from: string[]; hint: string }> = {
  // Online orders awaiting payment are confirmed by the payment, not in bulk.
  CONFIRMED: { from: ["COD_CONFIRM"], hint: "only COD orders awaiting confirmation can be confirmed in bulk" },
  PACKED: { from: ["CONFIRMED"], hint: "only confirmed orders can be packed" },
};

// Separate actions per target: React won't let a button carry both a server action and its own name/value.
export async function bulkMarkConfirmed(fd: FormData) {
  return bulkUpdateStatus(fd, "CONFIRMED");
}

export async function bulkMarkPacked(fd: FormData) {
  return bulkUpdateStatus(fd, "PACKED");
}

async function bulkUpdateStatus(fd: FormData, to: string) {
  const u = await guard("orders");
  if (!canWorkOrders(u.role)) throw new Error(NO_ORDER_WORK);
  const ids = [...new Set(fd.getAll("ids").map(String).filter(Boolean))].slice(0, 200);
  // Keep the list's filters when coming back. Only a query string is accepted, never a path.
  const back = new URLSearchParams(String(fd.get("back") ?? ""));
  back.delete("notice");
  const done = (notice: string) => {
    back.set("notice", notice);
    redirect(`/admin/orders?${back.toString()}`);
  };
  const rule = BULK_TARGETS[to];
  if (!rule) return done("Choose Confirmed or Packed.");
  if (ids.length === 0) return done("Tick at least one order first.");

  const orders = await db.order.findMany({ where: { id: { in: ids } }, select: { id: true, number: true, status: true, duplicateCheck: true } });
  const moved: string[] = [];
  const skipped: string[] = [];
  const held: string[] = [];
  for (const o of orders) {
    // A possible duplicate is confirmed only after someone has looked at it (order page: Not a duplicate).
    if (to === "CONFIRMED" && heldAsDuplicate(o)) {
      held.push(o.number);
      continue;
    }
    if (!rule.from.includes(o.status) || !NEXT_STATUSES[o.status]?.includes(to)) {
      skipped.push(`${o.number} (${ORDER_STATUS_LABEL[o.status] ?? o.status})`);
      continue;
    }
    try {
      await changeOrderStatus(o.id, to, u.phone, { note: "Bulk update from orders list" });
      moved.push(o.number);
    } catch (e) {
      skipped.push(`${o.number} (${e instanceof Error ? e.message : "failed"})`);
    }
  }
  if (moved.length) {
    await logActivity(u.phone, "orders", `bulk marked orders ${to.toLowerCase()}`, { target: `${moved.length} orders`, detail: moved.join(", ") });
  }
  revalidatePath("/admin/orders");
  const label = ORDER_STATUS_LABEL[to].toLowerCase();
  let msg = moved.length ? `${moved.length} order${moved.length === 1 ? "" : "s"} marked ${label}.` : `No orders were marked ${label}.`;
  if (skipped.length) msg += ` Skipped ${skipped.length} (${rule.hint}): ${skipped.slice(0, 10).join(", ")}${skipped.length > 10 ? "…" : ""}`;
  if (held.length) msg += ` Not confirmed (possible duplicate, check the order first): ${held.slice(0, 10).join(", ")}${held.length > 10 ? "…" : ""}`;
  return done(msg);
}

/* ---------- Order detail ---------- */

const addressSchema = z.object({
  name: z.string().trim().min(2, "Enter the recipient's name").max(80, "Name is too long"),
  phone: z.string().trim().min(1, "Enter a mobile number"),
  line1: z.string().trim().min(5, "Enter the house/street address (at least 5 characters)").max(160, "Address line 1 is too long"),
  line2: z.string().trim().max(160, "Address line 2 is too long").optional(),
  city: z.string().trim().min(2, "Enter the city").max(60, "City name is too long"),
  state: z.string().refine((s) => INDIAN_STATES.includes(s), "Choose a state"),
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit pincode"),
});

export async function updateShippingAddress(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("orders");
  const id = String(fd.get("id") ?? "");
  const parsed = addressSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const d = parsed.data;
  const phone = normalisePhone(d.phone);
  if (!phone) return { error: "Enter a valid 10-digit Indian mobile number" };
  const order = await db.order.findUnique({ where: { id } });
  if (!order) return { error: "Order not found" };
  if (!ADDRESS_EDITABLE.includes(order.status)) return { error: "The address can't be changed once the order has shipped" };
  // The tax invoice exists from confirmation, with GST worked out for the delivery state (CGST+SGST or IGST).
  // Moving it to another state afterwards would make the issued invoice wrong.
  if (d.state !== order.shipState && !["PENDING_PAYMENT", "COD_CONFIRM"].includes(order.status)) {
    return { error: `The invoice is already issued with GST for ${order.shipState}. To deliver to another state, cancel this order and enter a new one.` };
  }
  const pin = await checkPincode(d.pincode);
  if (!pin.serviceable) return { error: "We don't deliver to this pincode" };
  if (order.paymentMethod === "COD" && !pin.codAllowed) return { error: "Cash on delivery isn't available for this pincode, so this COD order can't be moved there" };
  if (deliveryModeChangeRefused(order, d.pincode, await isLocalPincode(d.pincode))) {
    return { error: order.deliveryMode === "LOCAL" ? "This is a local delivery order: the new pincode is outside our own delivery area. Cancel and re-enter the order to send it by courier." : "This pincode is in our own delivery area, so this courier order can't be moved there. Keep the old pincode or re-enter the order." };
  }

  const fmt = (a: { name: string; phone: string; line1: string; line2?: string | null; city: string; state: string; pincode: string }) =>
    `${a.name}, ${a.phone}, ${a.line1}${a.line2 ? `, ${a.line2}` : ""}, ${a.city}, ${a.state} ${a.pincode}`;
  const before = fmt({ name: order.shipName, phone: order.shipPhone, line1: order.shipLine1, line2: order.shipLine2, city: order.shipCity, state: order.shipState, pincode: order.shipPincode });
  const after = fmt({ ...d, phone });
  if (before === after) return { ok: "Nothing changed" };

  await db.order.update({
    where: { id },
    data: {
      shipName: d.name, shipPhone: phone, shipLine1: d.line1, shipLine2: d.line2 || null, shipCity: d.city, shipState: d.state, shipPincode: d.pincode,
      events: { create: { status: order.status, actor: u.phone, note: `Shipping details changed. Was: ${before}` } },
    },
  });
  await logActivity(u.phone, "orders", "changed shipping address", { target: order.number, targetId: id, detail: `${before} → ${after}` });
  revalidatePath(`/admin/orders/${id}`);
  return { ok: "Shipping details saved" };
}

export async function recordRefund(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("orders");
  const r = await applyRefund(u, {
    orderId: String(fd.get("id") ?? ""),
    amountPaise: paise(fd.get("amount")),
    method: String(fd.get("method") ?? ""),
    reference: String(fd.get("reference") ?? "").trim().slice(0, 80),
    moveStatus: fd.get("markRefunded") === "on",
    // The form sends creditNote=on (ticked by default); untick for e.g. an overpayment returned.
    creditNote: { issue: fd.get("creditNoteShown") ? fd.get("creditNote") === "on" : true },
  });
  return r.error ? { error: r.error } : { ok: r.ok };
}

export type { OrderRefundInput } from "@/lib/orders/refunds";

/**
 * Records money returned on an order with the same rules as the order page's refund form
 * (used by returns). Staff with the orders area only.
 */
export async function recordOrderRefund(i: OrderRefundInput): Promise<FormResult & { full?: boolean; moved?: boolean; creditNote?: string }> {
  const u = await guard("orders");
  return applyRefund(u, i);
}

/** The shared refund (src/lib/orders/refunds.ts) plus the staff activity log and page refreshes. */
async function applyRefund(u: { phone: string; role: string }, i: OrderRefundInput): Promise<FormResult & { full?: boolean; moved?: boolean; creditNote?: string }> {
  const actor = u.phone;
  if (!canRefund(u.role)) return { error: "Your role can't record refunds. Ask a manager, accounts or support." };
  // Support staff may refund only up to Settings → "Support refund limit" per order (0 = no limit).
  const cap = refundLimitFor(u.role, await getSettings());
  if (cap != null && i.amountPaise > 0) {
    const o = await db.order.findUnique({ where: { id: i.orderId }, select: { refundedPaise: true } });
    if ((o?.refundedPaise ?? 0) + i.amountPaise > cap) return { error: refundLimitMessage(cap, o?.refundedPaise ?? 0) };
  }
  const r = await applyOrderRefund(actor, i);
  if (r.error) return { error: r.error };
  await logActivity(actor, "orders", "recorded refund", { target: r.orderNumber, targetId: i.orderId, detail: `${r.note}${r.creditNote ? ` · credit note ${r.creditNote}` : ""}` });
  revalidatePath(`/admin/orders/${i.orderId}`);
  revalidatePath("/admin/orders");
  revalidatePath("/admin/accounting");
  return { ok: r.ok, full: r.full, moved: r.moved, creditNote: r.creditNote };
}

export async function resendOrderUpdate(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const u = await guard("orders");
  const id = String(fd.get("id") ?? "");
  const order = await db.order.findUnique({ where: { id } });
  if (!order) return { error: "Order not found" };
  if (!CUSTOMER_MESSAGE_STATUSES.includes(order.status)) return { error: `There's no customer message for "${ORDER_STATUS_LABEL[order.status] ?? order.status}" orders` };
  await notifyOrderStatus(order, order.status);
  await db.orderEvent.create({ data: { orderId: id, status: order.status, actor: u.phone, note: "Status update re-sent to customer on WhatsApp" } });
  await logActivity(u.phone, "orders", "re-sent order update", { target: order.number, targetId: id, detail: `WhatsApp to ${order.shipPhone}` });
  revalidatePath(`/admin/orders/${id}`);
  return { ok: `WhatsApp update sent to ${order.shipPhone}` };
}

/* ---------- Manual (phone / WhatsApp / store) orders ---------- */

export type CustomerLookup =
  | { error: string }
  | {
      found: boolean;
      phone: string;
      name: string;
      email: string;
      addresses: { id: string; name: string; phone: string; line1: string; line2: string; city: string; state: string; pincode: string; isDefault: boolean }[];
    };

export async function findCustomerByPhone(rawPhone: string): Promise<CustomerLookup> {
  await guard("orders");
  const phone = normalisePhone(String(rawPhone ?? ""));
  if (!phone) return { error: "Enter a valid 10-digit Indian mobile number" };
  const user = await db.user.findUnique({ where: { phone }, include: { addresses: { orderBy: { isDefault: "desc" } } } });
  if (!user) return { found: false, phone, name: "", email: "", addresses: [] };
  if (isStaff(user.role)) return { error: "This number belongs to a staff account. Use the customer's own number." };
  if (user.blocked) return { error: `This customer is blocked${user.blockedReason ? `: ${user.blockedReason}` : ""}. Unblock them under Customers first.` };
  return {
    found: true,
    phone,
    name: user.name ?? "",
    email: user.email ?? "",
    addresses: user.addresses.map((a) => ({ id: a.id, name: a.name, phone: a.phone, line1: a.line1, line2: a.line2 ?? "", city: a.city, state: a.state, pincode: a.pincode, isDefault: a.isDefault })),
  };
}

const manualSchema = z.object({
  phone: z.string(),
  name: z.string().trim().min(2, "Enter the customer's name").max(80, "Name is too long"),
  email: z.string().trim().email("Email address doesn't look right").max(120).optional().or(z.literal("")),
  lines: z
    .array(z.object({ variantId: z.string().min(1), qty: z.number().int("Quantities must be whole numbers").min(1, "Quantity must be at least 1").max(50, "Maximum 50 of one item per order") }))
    .min(1, "Add at least one product")
    .max(50, "Too many lines in one order"),
  address: addressSchema,
  saveAddress: z.boolean().optional(),
  payment: z.enum(["COD", "PAID"], { message: "Choose how the customer is paying" }),
  paidVia: z.enum(["UPI", "Bank transfer", "Cash"]).optional(),
  paymentRef: z.string().trim().max(80, "Payment reference is too long").optional(),
  couponCode: z.string().trim().max(30).optional(),
  source: z.enum(["PHONE", "WHATSAPP", "STORE"], { message: "Choose where the order came from" }),
  confirmNow: z.boolean().optional(),
  note: z.string().trim().max(300, "Note is too long").optional(),
});
export type ManualOrderInput = z.input<typeof manualSchema>;

export type ManualPreview = {
  error?: string;
  lines: { variantId: string; name: string; qty: number; unitPaise: number; linePaise: number; available: number }[];
  subtotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  codFeePaise: number;
  totalPaise: number;
  taxPaise: number;
  couponError: string | null;
  couponApplied: string | null;
  problems: string[];
  codAllowed: boolean;
  /** Why cash on delivery isn't offered for this order, in words staff can act on (null when it is offered). */
  codReason: string | null;
  pincodeNote: string | null;
};

async function priceManual(input: { lines: { variantId: string; qty: number }[]; couponCode?: string; payment: "COD" | "PAID"; pincode?: string; state?: string; phone?: string }) {
  const pinOk = !!input.pincode && /^[1-9]\d{5}$/.test(input.pincode);
  const pin = pinOk ? await checkPincode(input.pincode!) : null;
  const phone = input.phone ? normalisePhone(input.phone) : null;
  const user = phone ? await db.user.findUnique({ where: { phone }, select: { id: true } }) : null;
  const quote = await quoteCart(input.lines, {
    couponCode: input.couponCode || null,
    paymentMethod: input.payment === "COD" ? "COD" : "ONLINE",
    codAllowedForPincode: pin ? pin.codAllowed : true,
    userId: user?.id ?? null,
    destination: pinOk ? { pincode: input.pincode!, state: input.state ?? null } : null,
  });
  return { quote, pin, pinOk };
}

export async function previewManualOrder(input: { lines: { variantId: string; qty: number }[]; couponCode?: string; payment: "COD" | "PAID"; pincode?: string; phone?: string }): Promise<ManualPreview> {
  await guard("orders");
  const lines = (Array.isArray(input?.lines) ? input.lines : [])
    .slice(0, 50)
    .map((l) => ({ variantId: String(l.variantId), qty: Math.floor(Number(l.qty) || 0) }))
    .filter((l) => l.qty > 0);
  const { quote, pin, pinOk } = await priceManual({ ...input, lines, payment: input?.payment === "PAID" ? "PAID" : "COD" });
  const { codMaxOrderPaise } = await getSettings();
  const codSwitchedOff = codMaxOrderPaise <= 0;
  const codReason = quote.codAllowed
    ? null
    : codSwitchedOff
      ? "Cash on delivery is switched off for every order in Settings (“Max order value for COD” is ₹0)."
      : pin && !pin.codAllowed
        ? "Cash on delivery isn't offered for this pincode."
        : quote.totalPaise > codMaxOrderPaise
          ? `This order is above the cash-on-delivery limit of ${rupees(codMaxOrderPaise)} (Settings → Max order value for COD).`
          : "Cash on delivery is switched off for this delivery area (Shipping → delivery rules).";
  return {
    lines: quote.lines.map((l) => ({ variantId: l.variantId, name: `${l.productName} · ${l.variantLabel}`, qty: l.qty, unitPaise: l.unitPaise, linePaise: l.linePaise, available: l.available })),
    subtotalPaise: quote.subtotalPaise,
    discountPaise: quote.discountPaise,
    shippingPaise: quote.shippingPaise,
    codFeePaise: quote.codFeePaise,
    totalPaise: quote.totalPaise,
    taxPaise: quote.taxPaise,
    couponError: input?.couponCode ? quote.couponError : null,
    couponApplied: quote.coupon?.code ?? quote.referral?.code ?? null,
    problems: quote.problems,
    codAllowed: quote.codAllowed,
    codReason,
    pincodeNote: !input?.pincode ? null : !pinOk ? "Enter a valid 6-digit pincode" : !pin?.serviceable ? "We don't deliver to this pincode" : codSwitchedOff ? `Delivers in about ${pin.etaDays} days · COD is switched off in Settings` : pin.codAllowed ? `Delivers in about ${pin.etaDays} days · COD available` : `Delivers in about ${pin.etaDays} days · prepaid only (no COD)`,
  };
}

export async function createManualOrder(raw: ManualOrderInput): Promise<{ error?: string; id?: string }> {
  const u = await guard("orders");
  const parsed = manualSchema.safeParse(raw);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const d = parsed.data;
  const phone = normalisePhone(d.phone);
  if (!phone) return { error: "Enter the customer's valid 10-digit mobile number" };
  const shipPhone = normalisePhone(d.address.phone);
  if (!shipPhone) return { error: "Enter a valid 10-digit mobile number for delivery" };
  if (d.payment === "PAID" && !d.paidVia) return { error: "Choose how the customer paid (UPI, bank transfer or cash)" };
  if (d.payment === "PAID" && d.paidVia !== "Cash" && !d.paymentRef) return { error: "Enter the UPI / bank transaction reference for the payment" };

  const pin = await checkPincode(d.address.pincode);
  if (!pin.serviceable) return { error: "We don't deliver to this pincode yet" };
  if (d.payment === "COD" && !pin.codAllowed) return { error: "Cash on delivery isn't available for this pincode. Take payment by UPI first." };

  // Customer: reuse by phone, or create a new customer account.
  let user = await db.user.findUnique({ where: { phone } });
  if (user && isStaff(user.role)) return { error: "This number belongs to a staff account. Use the customer's own number." };
  if (user?.blocked) return { error: "This customer is blocked and can't order. Unblock them under Customers first." };

  const { quote } = await priceManual({ lines: d.lines, couponCode: d.couponCode, payment: d.payment, pincode: d.address.pincode, state: d.address.state, phone });
  if (quote.lines.length === 0) return { error: "None of the chosen products are available" };
  if (quote.problems.length) return { error: quote.problems.join(". ") };
  if (d.couponCode && quote.couponError) return { error: quote.couponError };
  if (d.payment === "COD" && !quote.codAllowed) {
    const { codMaxOrderPaise } = await getSettings();
    return { error: codMaxOrderPaise <= 0 ? "Cash on delivery is switched off for every order in Settings. Take payment by UPI first, or turn COD on in Settings." : "Cash on delivery isn't available for this order. Take payment by UPI first." };
  }

  if (!user) {
    user = await db.user.create({ data: { phone, name: d.name, email: d.email || null, role: "CUSTOMER" } });
  } else if (!user.name || (d.email && !user.email)) {
    user = await db.user.update({ where: { id: user.id }, data: { ...(!user.name ? { name: d.name } : {}), ...(d.email && !user.email ? { email: d.email } : {}) } });
  }
  if (d.saveAddress) {
    const exists = await db.address.findFirst({ where: { userId: user.id, line1: d.address.line1, pincode: d.address.pincode } });
    if (!exists) {
      const hasDefault = await db.address.count({ where: { userId: user.id, isDefault: true } });
      await db.address.create({ data: { ...d.address, line2: d.address.line2 || null, phone: shipPhone, userId: user.id, isDefault: !hasDefault } });
    }
  }
  if (quote.referral) await db.user.update({ where: { id: user.id }, data: { referredById: quote.referral.referrerId } });

  const sourceLabel = { PHONE: "phone", WHATSAPP: "WhatsApp", STORE: "store" }[d.source];
  let order;
  try {
    order = await createOrder(
      user.id,
      quote,
      { ...d.address, line2: d.address.line2 || null, phone: shipPhone },
      d.payment === "COD" ? "COD" : "ONLINE",
      undefined,
      // It is confirmed right below when paid or already confirmed, so send only that one message.
      { actor: u.phone, note: `Order taken by ${sourceLabel}${d.note ? ` · ${d.note}` : ""}`, silent: d.payment === "PAID" || !!d.confirmNow },
    );
  } catch (e) {
    if (e instanceof Error && e.message === "OUT_OF_STOCK") return { error: "An item just went out of stock. Check the quantities and try again." };
    throw e;
  }
  await db.order.update({ where: { id: order.id }, data: { source: d.source, createdBy: u.phone, ...(d.note ? { notes: d.note } : {}) } });

  // Prepaid: the money is already in, so confirm with the payment reference.
  // COD: the customer confirmed on the call/chat, so skip the "reply YES" step if staff ticked it.
  if (d.payment === "PAID") {
    const ref = d.paymentRef || "cash";
    await changeOrderStatus(order.id, "CONFIRMED", u.phone, { paymentStatus: "PAID", paymentRef: `${d.paidVia}: ${ref}`.slice(0, 100), note: `Paid by ${d.paidVia}${d.paymentRef ? ` (ref ${d.paymentRef})` : ""}` });
  } else if (d.confirmNow) {
    await changeOrderStatus(order.id, "CONFIRMED", u.phone, { note: `COD confirmed with customer by ${sourceLabel}` });
  }

  await logActivity(u.phone, "orders", "created manual order", {
    target: order.number,
    targetId: order.id,
    detail: `${sourceLabel} · ${d.name} ${phone} · ${rupees(quote.totalPaise)} · ${d.payment === "COD" ? "COD" : `paid by ${d.paidVia}`}`,
  });
  revalidatePath("/admin/orders");
  return { id: order.id };
}
