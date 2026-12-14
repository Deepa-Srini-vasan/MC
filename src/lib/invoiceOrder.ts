import { db } from "./db";
import { isStaff } from "./auth";

/**
 * The order behind a tax invoice, if this viewer may see it: staff see any; customers their own; business
 * team members all of their business's. `viewer` null = the store itself (attaching the invoice to an email).
 * No invoice before payment, and a cancelled order only has one if it was paid (it then carries a credit note).
 */
export async function invoiceOrderFor(number: string, viewer: { uid: string; role: string } | null) {
  let scope = {};
  if (viewer && !isStaff(viewer.role)) {
    const [member, owned] = await Promise.all([
      db.businessMember.findUnique({ where: { userId: viewer.uid } }),
      db.businessAccount.findUnique({ where: { userId: viewer.uid } }),
    ]);
    const businessId = owned?.id ?? member?.businessId;
    scope = { OR: [{ userId: viewer.uid }, ...(businessId ? [{ businessId }] : [])] };
  }
  const order = await db.order.findFirst({
    where: { number, ...scope },
    include: { business: true, items: { include: { allocations: { include: { batch: true } } } } },
  });
  if (!order || order.status === "PENDING_PAYMENT") return null;
  if (order.status === "CANCELLED" && !(await db.creditNote.count({ where: { orderId: order.id } }))) return null;
  return order;
}

export type InvoiceOrder = NonNullable<Awaited<ReturnType<typeof invoiceOrderFor>>>;
