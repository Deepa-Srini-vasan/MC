import { db } from "@/lib/db";
import { currentBusiness } from "@/lib/b2b";
import { statementCsv } from "@/lib/b2bStatement";

/** Statement of account (CSV) for the signed-in business: every invoice and payment with a running balance. */
export async function GET() {
  const b = await currentBusiness();
  if (!b || b.status !== "APPROVED") return new Response("Not found", { status: 404 });
  const [orders, payments] = await Promise.all([
    db.order.findMany({ where: { businessId: b.id }, select: { number: true, createdAt: true, poNumber: true, status: true, totalPaise: true, dueDate: true } }),
    db.b2BPayment.findMany({ where: { businessId: b.id }, select: { receivedAt: true, amountPaise: true, method: true, reference: true, order: { select: { number: true } } } }),
  ]);
  const csv = statementCsv(orders, payments.map((p) => ({ ...p, orderNumber: p.order.number })), { name: b.businessName, gstin: b.gstin });
  const day = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="Statement-${day}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
