import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { parseRange, istDay } from "@/lib/finance/reports";
import { periodBounds, settlementMath } from "@/lib/payments/reconcile";
import { toCsv, inr } from "@/lib/core/csv";

/** CSV of gateway payments/refunds (by capture date) or payouts (by settlement date) for a period. */
export async function GET(req: Request) {
  const staff = await requireStaff("reports");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const range = parseRange(sp);
  const when = periodBounds(range);
  let header: string[];
  let rows: (string | number | null)[][];

  if (sp.kind === "payments") {
    const list = await db.gatewayPayment.findMany({
      where: { capturedAt: when, kind: { not: "LOCK" } }, // LOCK = a refund still being sent or checked
      include: { order: { select: { number: true, totalPaise: true } }, settlement: { select: { settlementId: true, settledAt: true, utr: true } } },
      orderBy: { capturedAt: "asc" },
    });
    header = ["Date", "Gateway", "Type", "Payment / refund ID", "Order", "Order total (₹)", "Amount (₹)", "Fee (₹)", "GST on fee (₹)", "Net (₹)", "Method", "Status", "Payout ID", "Payout date", "UTR"];
    rows = list.map((p) => {
      const net = p.kind === "REFUND" ? -(p.amountPaise + p.feePaise + p.taxPaise) : p.amountPaise - p.feePaise - p.taxPaise;
      return [
        istDay(p.capturedAt), p.gateway, p.kind === "REFUND" ? "Refund" : "Payment", p.paymentId, p.order?.number ?? null, p.order ? inr(p.order.totalPaise) : null,
        inr(p.kind === "REFUND" ? -p.amountPaise : p.amountPaise), inr(p.feePaise), inr(p.taxPaise), inr(net), p.method, p.status,
        p.settlement?.settlementId ?? null, p.settlement ? istDay(p.settlement.settledAt) : null, p.settlement?.utr ?? null,
      ];
    });
  } else if (sp.kind === "settlements") {
    const list = await db.settlement.findMany({ where: { settledAt: when }, include: { payments: true }, orderBy: { settledAt: "asc" } });
    header = ["Date", "Gateway", "Payout ID", "UTR", "Lines", "Payments (₹)", "Fees (₹)", "GST on fees (₹)", "Refunds (₹)", "Expected (₹)", "Received (₹)", "Difference (₹)", "Status", "Note"];
    rows = list.map((s) => {
      const m = settlementMath(s, s.payments);
      return [istDay(s.settledAt), s.gateway, s.settlementId, s.utr, m.count, inr(m.gross), inr(m.fees), inr(m.tax), inr(m.refunds), inr(m.expected), inr(s.amountPaise), inr(m.diff), m.status, m.note];
    });
  } else {
    return new Response("Unknown export", { status: 404 });
  }

  return new Response(toCsv(header, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="nutri-foodzee_${sp.kind}_${range.from}_to_${range.to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
