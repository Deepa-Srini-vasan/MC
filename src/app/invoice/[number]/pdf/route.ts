import { NextResponse } from "next/server";
import { viewerFor } from "@/lib/auth/auth";
import { invoiceOrderFor } from "@/lib/orders/invoiceOrder";
import { invoicePdf } from "@/lib/finance/invoicePdf";

/** The tax invoice as a PDF download (same access rules as the invoice page). */
export async function GET(_req: Request, { params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const s = await viewerFor("orders");
  const order = s ? await invoiceOrderFor(number, s) : null;
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const pdf = await invoicePdf(order);
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="Invoice-${order.number}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
