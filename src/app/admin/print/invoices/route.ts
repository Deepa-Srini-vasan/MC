import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/auth";
import { invoiceOrdersByIds } from "@/lib/orders/invoiceOrder";
import { invoicesPdf } from "@/lib/finance/invoicePdf";
import { parseIds } from "../orders";

/** Orders → tick orders → Print invoices: one PDF with every invoice, one after another (QA-132). */
export async function GET(req: Request) {
  if (!(await requireStaff("orders"))) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const ids = parseIds({ ids: new URL(req.url).searchParams.getAll("ids") });
  const orders = ids.length ? await invoiceOrdersByIds(ids) : [];
  if (!orders.length) return NextResponse.json({ error: "None of the ticked orders has an invoice yet (unpaid, or cancelled before payment)." }, { status: 404 });
  const pdf = await invoicesPdf(orders);
  const name = orders.length === 1 ? `Invoice-${orders[0].number}.pdf` : `Invoices-${orders.length}.pdf`;
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"`, "Cache-Control": "private, no-store" } });
}
