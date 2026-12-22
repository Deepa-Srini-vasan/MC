import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/core/db";
import { readSession } from "@/lib/auth/auth";
import { currentBusiness, quoteB2B, canOrder } from "@/lib/b2b/b2b";
import { createOrder } from "@/lib/orders/orders";
import { orderAttributionFromCookie } from "@/lib/marketing/utmCookie";

/** Buyer accepts (turning the quote into an order) or declines a quote sales has sent. */
export async function POST(req: Request) {
  const s = await readSession();
  const b = await currentBusiness();
  if (!s || !b || b.status !== "APPROVED") return NextResponse.json({ error: "Business account not approved" }, { status: 403 });
  if (!canOrder(b)) return NextResponse.json({ error: "Your role on this business account can't place orders. Ask the account owner." }, { status: 403 });
  const { number, action, paymentMethod, poNumber } = await req.json().catch(() => ({}));
  const q = await db.quote.findFirst({ where: { number: String(number), businessId: b.id }, include: { items: true } });
  if (!q || q.status !== "SENT") return NextResponse.json({ error: "This quote can't be changed" }, { status: 400 });
  if (q.validUntil && q.validUntil < new Date()) {
    await db.quote.update({ where: { id: q.id }, data: { status: "EXPIRED" } });
    return NextResponse.json({ error: "This quote has expired. Please request a new one." }, { status: 400 });
  }
  if (action === "decline") {
    await db.quote.update({ where: { id: q.id }, data: { status: "DECLINED" } });
    return NextResponse.json({ ok: true });
  }
  if ((await db.user.findUnique({ where: { id: s.uid }, select: { blocked: true } }))?.blocked) {
    return NextResponse.json({ error: "This account is on hold. Please contact support." }, { status: 403 });
  }
  const method = ["CREDIT", "BANK_TRANSFER", "ONLINE"].includes(paymentMethod) ? paymentMethod : "BANK_TRANSFER";
  const prices = new Map(q.items.map((i) => [i.variantId, i.unitPaise ?? 0]));
  const quote = await quoteB2B(q.items.map((i) => ({ variantId: i.variantId, qty: i.qty })), b, { priceOverride: prices, freightOverridePaise: q.freightPaise });
  const stock = quote.problems.filter((p) => p.includes("in stock"));
  if (stock.length) return NextResponse.json({ error: `${stock.join(". ")} Our team will contact you about delivery dates.` }, { status: 409 });
  // Any other problem (an item withdrawn since the quote, a line dropped) would place a different order than quoted.
  const other = quote.problems.filter((p) => !p.includes("in stock"));
  if (other.length || quote.lines.length !== q.items.length) {
    return NextResponse.json({ error: `${other.join(". ") || "Some quoted items are no longer available."} Please ask us for an updated quote.` }, { status: 409 });
  }
  if (method === "CREDIT" && !quote.credit.allowed) return NextResponse.json({ error: quote.credit.reason }, { status: 400 });

  let order;
  try {
    order = await createOrder(
      s.uid, quote,
      { name: b.businessName, phone: (await db.user.findUniqueOrThrow({ where: { id: s.uid } })).phone, line1: b.line1, line2: b.line2, city: b.city, state: b.state, pincode: b.pincode, gstin: b.gstin },
      method,
      { businessId: b.id, poNumber, creditDays: b.creditDays, needsEwayBill: quote.needsEwayBill, quoteId: q.id },
      { utm: await orderAttributionFromCookie() },
    );
  } catch (e) {
    // One order per quote (Order.quoteId is unique): a second accept sent at the same moment lands here.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return NextResponse.json({ error: "This quote has already been accepted." }, { status: 409 });
    if (e instanceof Error && e.message === "CREDIT_CHANGED") return NextResponse.json({ error: "Your available credit changed. Please check your statement and try again." }, { status: 409 });
    if (e instanceof Error && e.message === "OUT_OF_STOCK") return NextResponse.json({ error: "Some stock just sold out. Our team will contact you about delivery dates." }, { status: 409 });
    throw e;
  }
  await db.quote.updateMany({ where: { id: q.id }, data: { status: "ACCEPTED" } });
  return NextResponse.json({ ok: true, number: order.number, next: method === "ONLINE" ? `/pay/${order.number}` : `/b2b/orders/${order.number}` });
}
