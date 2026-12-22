import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { currentBusiness, nextQuoteNumber, canOrder } from "@/lib/b2b/b2b";
import { notify } from "@/lib/messaging/notify";

const schema = z.object({
  lines: z.array(z.object({ variantId: z.string(), qty: z.number().int().min(1).max(100_000) })).min(1).max(200),
  note: z.string().trim().max(1000).optional(),
});

/** Buyer asks sales for a price on a large or custom order. */
export async function POST(req: Request) {
  const b = await currentBusiness();
  if (!b || b.status !== "APPROVED") return NextResponse.json({ error: "Business account not approved" }, { status: 403 });
  if (!canOrder(b)) return NextResponse.json({ error: "Your role on this business account can't place orders. Ask the account owner." }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Add at least one product with a quantity" }, { status: 400 });
  const ids = parsed.data.lines.map((l) => l.variantId);
  const valid = await db.variant.count({ where: { id: { in: ids } } });
  if (valid !== new Set(ids).size) return NextResponse.json({ error: "Some products are no longer available" }, { status: 400 });
  const q = await db.quote.create({
    data: {
      number: await nextQuoteNumber(),
      businessId: b.id,
      buyerNote: parsed.data.note || null,
      items: { create: parsed.data.lines.map((l) => ({ variantId: l.variantId, qty: l.qty })) },
    },
  });
  await notify("EMAIL", "sales-team", "b2b_quote_requested", `${b.businessName} requested quote ${q.number}.`);
  return NextResponse.json({ ok: true, number: q.number });
}
