import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth/auth";
import { currentBusiness } from "@/lib/b2b/b2b";
import { pricedQuote, quotePdf } from "@/lib/finance/quotePdf";

/** A priced quote as a PDF (QA-145): for the business that asked for it, or for staff with B2B access. */
export async function GET(_req: Request, { params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const staff = await requireStaff("b2b");
  const b = staff ? null : await currentBusiness();
  if (!staff && (!b || b.status !== "APPROVED")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const q = await pricedQuote(number, staff ? undefined : b!.id);
  if (!q) return NextResponse.json({ error: "This quote isn't priced yet." }, { status: 404 });
  const pdf = await quotePdf(q);
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="Quote-${q.number}.pdf"`, "Cache-Control": "private, no-store" } });
}
