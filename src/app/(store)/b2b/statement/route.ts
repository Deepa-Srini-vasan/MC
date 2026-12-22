import { db } from "@/lib/core/db";
import { currentBusiness } from "@/lib/b2b/b2b";
import { statementCsv } from "@/lib/b2b/b2bStatement";
import { amountReceived } from "@/app/admin/(panel)/orders/helpers";

/** Statement of account (CSV) for the signed-in business: every invoice and payment with a running balance. */
export async function GET() {
  const b = await currentBusiness();
  if (!b || b.status !== "APPROVED") return new Response("Not found", { status: 404 });
  const [orders, payments] = await Promise.all([
    db.order.findMany({
      where: { businessId: b.id },
      select: {
        id: true, number: true, createdAt: true, updatedAt: true, poNumber: true, status: true, totalPaise: true, dueDate: true,
        amountPaidPaise: true, paymentStatus: true, paymentMethod: true, codAdvancePaise: true, refundedPaise: true,
        creditNotes: { select: { number: true, createdAt: true, totalPaise: true } },
      },
    }),
    db.b2BPayment.findMany({ where: { businessId: b.id }, select: { receivedAt: true, amountPaise: true, method: true, reference: true, orderId: true, order: { select: { number: true } } } }),
  ]);
  const recorded = new Map<string, number>();
  for (const p of payments) recorded.set(p.orderId, (recorded.get(p.orderId) ?? 0) + p.amountPaise);
  const rows = orders.map((o) => ({
    ...o,
    // Received but not as a recorded payment = paid online through the gateway.
    otherPaidPaise: Math.max(0, amountReceived(o) - (recorded.get(o.id) ?? 0)),
    refundedAt: o.updatedAt,
  }));
  const csv = statementCsv(rows, payments.map((p) => ({ ...p, orderNumber: p.order.number })), { name: b.businessName, gstin: b.gstin });
  const day = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="Statement-${day}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
