"use server";

import { NO_ORDER_WORK, canWorkOrders } from "@/lib/orders/refundLimits";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { changeOrderStatus } from "@/lib/orders/orders";
import { logActivity } from "@/lib/core/audit";
import { orderSlotLabel } from "@/lib/shipping/localBooking";

async function guard() {
  const u = await requireStaff("orders");
  if (!u) throw new Error("You don't have access to packing");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  if (!canWorkOrders(u.role)) throw new Error(NO_ORDER_WORK);
  return u;
}

export type PackLine = { sku: string; productName: string; variantLabel: string; qty: number; batches: string[]; imageUrl: string | null; imageColor: string };
export type PackOrder = { id: string; number: string; status: string; shipName: string; city: string; pincode: string; cod: boolean; notes: string | null; lines: PackLine[];
  /** Gift order: wrap it (if asked), add the printed message card, no prices in the box. */
  gift: { wrap: boolean; message: string | null; from: string | null } | null;
  /** The customer changed the delivery address after ordering: a slip printed earlier shows the old one. */
  addressChangedAt: string | null;
  /** Local delivery by our own riders: the booked slot ("Thu 5 Dec, 4–7 pm"); null for courier orders. */
  localSlot: string | null;
  /** 0 normal, 1 high, 2 urgent */
  priority: number;
  tags: { id: string; name: string; color: string }[];
};
export type LookupResult = { order?: PackOrder; error?: string };

/** Finds an order by a scanned order number or courier AWB. Only confirmed orders can be packed here. */
export async function lookupOrderForPacking(code: string): Promise<LookupResult> {
  await guard();
  const c = code.trim().toUpperCase();
  if (!c) return { error: "Scan or type an order number" };
  const o = await db.order.findFirst({
    where: { OR: [{ number: c }, { awb: code.trim() }] },
    include: {
      items: { include: { variant: { select: { product: { select: { imageUrl: true, imageColor: true } } } }, allocations: { include: { batch: { select: { batchNo: true } } } } } },
      tags: { orderBy: { createdAt: "asc" }, select: { tag: { select: { id: true, name: true, color: true } } } },
    },
  });
  if (!o) return { error: `No order found for “${code.trim()}”` };
  if (o.status !== "CONFIRMED") {
    const why = o.status === "PACKED" ? "is already packed" : o.status === "COD_CONFIRM" ? "is waiting for COD confirmation" : o.status === "PENDING_PAYMENT" ? "is waiting for payment" : `is ${o.status.toLowerCase().replace(/_/g, " ")}`;
    return { error: `${o.number} ${why}, so it can't be packed now.` };
  }
  // Merge lines that share a SKU so the packer scans each product against one total.
  const bySku = new Map<string, PackLine>();
  for (const i of o.items) {
    const line = bySku.get(i.sku) ?? { sku: i.sku, productName: i.productName, variantLabel: i.variantLabel, qty: 0, batches: [], ...i.variant.product };
    line.qty += i.qty;
    for (const a of i.allocations) if (!line.batches.includes(a.batch.batchNo)) line.batches.push(a.batch.batchNo);
    bySku.set(i.sku, line);
  }
  return {
    order: {
      id: o.id, number: o.number, status: o.status, shipName: o.shipName, city: o.shipCity, pincode: o.shipPincode,
      cod: o.paymentMethod === "COD", notes: o.notes, lines: [...bySku.values()],
      gift: o.giftWrap || o.giftMessage || o.giftFrom ? { wrap: o.giftWrap, message: o.giftMessage, from: o.giftFrom } : null,
      addressChangedAt: o.addressChangedAt ? o.addressChangedAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : null,
      localSlot: o.deliveryMode === "LOCAL" ? orderSlotLabel(o) ?? "slot not set" : null,
      priority: o.priority,
      tags: o.tags.map((t) => t.tag),
    },
  };
}

/**
 * Marks an order packed after every unit was scanned. The server re-checks the scan counts
 * against the order so a tampered or stale page can't pack the wrong items.
 */
export async function packScannedOrder(orderId: string, scanned: Record<string, number>, override: string | null): Promise<{ ok?: string; error?: string }> {
  const u = await guard();
  const o = await db.order.findUnique({ where: { id: orderId }, include: { items: true } });
  if (!o) return { error: "Order not found" };
  if (o.status !== "CONFIRMED") return { error: `${o.number} is no longer waiting to be packed` };
  const need = new Map<string, number>();
  for (const i of o.items) need.set(i.sku, (need.get(i.sku) ?? 0) + i.qty);
  const problems = [...need].filter(([sku, qty]) => (scanned[sku] ?? 0) !== qty).map(([sku, qty]) => `${sku}: ${scanned[sku] ?? 0} of ${qty}`);
  const extra = Object.keys(scanned).filter((sku) => !need.has(sku) && scanned[sku] > 0);
  const reason = override?.trim();
  if ((problems.length || extra.length) && !reason) return { error: "Not every item matches the order. Finish scanning, or give a reason to pack anyway." };
  const note = problems.length || extra.length
    ? `Packed with scan mismatch (${[...problems, ...extra.map((s) => `${s}: not in order`)].join(", ")}). Reason: ${reason}`
    : "Packed · every unit scanned and checked";
  await changeOrderStatus(o.id, "PACKED", u.phone, { note });
  await logActivity(u.phone, "orders", reason ? "packed order with scan override" : "packed order by scan", { target: o.number, targetId: o.id, detail: reason ?? undefined });
  revalidatePath("/admin/pack");
  revalidatePath(`/admin/orders/${o.id}`);
  revalidatePath("/admin/orders");
  return { ok: `${o.number} packed` };
}
