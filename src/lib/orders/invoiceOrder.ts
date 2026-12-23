import type { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import type { Viewer } from "@/lib/auth/auth";

/**
 * The order behind a tax invoice, if this viewer may see it: staff who handle orders see any (viewerFor("orders"));
 * customers their own; business team members all of their business's. `viewer` null = the store itself (attaching the invoice to an email).
 * No invoice before payment, and a cancelled order only has one if it was paid (it then carries a credit note).
 */
export async function invoiceOrderFor(number: string, viewer: Viewer | null) {
  const order = await db.order.findFirst({
    where: { number, ...(viewer ? await ordersVisibleTo(viewer) : {}) },
    include: { business: true, items: { include: { allocations: { include: { batch: true } } } } },
  });
  if (!order || order.status === "PENDING_PAYMENT") return null;
  if (order.status === "CANCELLED" && !(await db.creditNote.count({ where: { orderId: order.id } }))) return null;
  return order;
}

/** Prisma `where` for the orders whose invoices and credit notes this viewer may open. */
export async function ordersVisibleTo(viewer: Viewer): Promise<Prisma.OrderWhereInput> {
  if (viewer.staff) return {};
  const [member, owned] = await Promise.all([
    db.businessMember.findUnique({ where: { userId: viewer.uid } }),
    db.businessAccount.findUnique({ where: { userId: viewer.uid } }),
  ]);
  const businessId = owned?.id ?? member?.businessId;
  return { OR: [{ userId: viewer.uid }, ...(businessId ? [{ businessId }] : [])] };
}

/** Staff bulk print: the invoiceable orders among these ids, in the order given (same rules as above). */
export async function invoiceOrdersByIds(ids: string[]) {
  const rows = await db.order.findMany({
    where: { id: { in: ids }, status: { not: "PENDING_PAYMENT" } },
    include: { business: true, items: { include: { allocations: { include: { batch: true } } } } },
  });
  const noted = new Set((await db.creditNote.findMany({ where: { orderId: { in: rows.filter((o) => o.status === "CANCELLED").map((o) => o.id) } }, select: { orderId: true } })).map((c) => c.orderId));
  const ok = new Map(rows.filter((o) => o.status !== "CANCELLED" || noted.has(o.id)).map((o) => [o.id, o]));
  return ids.map((id) => ok.get(id)).filter((o): o is (typeof rows)[number] => !!o);
}

export type InvoiceOrder = NonNullable<Awaited<ReturnType<typeof invoiceOrderFor>>>;
