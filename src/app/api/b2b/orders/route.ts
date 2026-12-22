import { NextResponse } from "next/server";
import { z } from "zod";
import { currentBusiness, quoteB2B, canOrder } from "@/lib/b2b/b2b";
import { readSession, normalisePhone } from "@/lib/auth/auth";
import { createOrder } from "@/lib/orders/orders";
import { db } from "@/lib/core/db";
import { orderAttributionFromCookie } from "@/lib/marketing/utmCookie";
import { getSettings } from "@/lib/core/settings";
import { advanceFor } from "@/lib/b2b/b2bAdvance";

const schema = z.object({
  lines: z.array(z.object({ variantId: z.string(), qty: z.number().int().min(1) })).min(1).max(200),
  paymentMethod: z.enum(["CREDIT", "BANK_TRANSFER", "ONLINE", "ADVANCE"]),
  poNumber: z.string().trim().max(40).optional(),
  siteId: z.string().max(40).optional(), // a saved delivery site (QA-028)
  deliverTo: z
    .object({
      name: z.string().trim().min(2).max(80),
      phone: z.string(),
      line1: z.string().trim().min(5).max(160),
      line2: z.string().trim().max(160).optional().nullable(),
      city: z.string().trim().min(2).max(60),
      pincode: z.string().regex(/^[1-9]\d{5}$/),
    })
    .optional(),
});

export async function POST(req: Request) {
  const s = await readSession();
  const b = await currentBusiness();
  if (!s || !b || b.status !== "APPROVED") return NextResponse.json({ error: "Your business account is not approved for ordering" }, { status: 403 });
  if (!canOrder(b)) return NextResponse.json({ error: "Your role on this business account can't place orders. Ask the account owner." }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Please check the order" }, { status: 400 });
  const d = parsed.data;

  const quote = await quoteB2B(d.lines, b);
  if (quote.lines.length === 0) return NextResponse.json({ error: "Your order is empty" }, { status: 400 });
  if (quote.problems.length) return NextResponse.json({ error: quote.problems.join(". ") }, { status: 409 });
  if (d.paymentMethod === "CREDIT" && !quote.credit.allowed) return NextResponse.json({ error: quote.credit.reason }, { status: 400 });

  const settings = await getSettings();
  const advancePaise = d.paymentMethod === "ADVANCE" ? advanceFor(quote.totalPaise, settings.b2bAdvancePct) : 0;
  if (d.paymentMethod === "ADVANCE" && advancePaise <= 0) return NextResponse.json({ error: "Part-advance payment isn't available" }, { status: 400 });
  // The balance of a part-advance order is owed on credit terms, so it needs credit room too (and no overdue invoices).
  if (d.paymentMethod === "ADVANCE") {
    const c = quote.credit;
    const reason = b.creditDays <= 0 || b.creditLimitPaise <= 0 ? "Your account is set up for prepaid orders: pay online or by bank transfer"
      : c.overduePaise > 0 ? "Please clear overdue invoices to order with part advance"
      : quote.totalPaise - advancePaise > c.availablePaise ? "The balance after the advance is above your available credit" : null;
    if (reason) return NextResponse.json({ error: reason }, { status: 400 });
  }

  const user = await db.user.findUniqueOrThrow({ where: { id: s.uid } });
  if (user.blocked) return NextResponse.json({ error: "This account is on hold. Please contact support." }, { status: 403 });
  // Deliveries go to the registered business address unless a different site is given (same state, for GST).
  const site = d.siteId ? await db.businessSite.findFirst({ where: { id: d.siteId, businessId: b.id } }) : null;
  if (d.siteId && !site) return NextResponse.json({ error: "That delivery site was removed. Choose another." }, { status: 400 });
  const dt = site ?? d.deliverTo;
  const phone = normalisePhone(dt?.phone ?? user.phone) ?? user.phone;
  const ship = dt
    ? { name: dt.name, phone, line1: dt.line1, line2: dt.line2 ?? null, city: dt.city, state: b.state, pincode: dt.pincode, gstin: b.gstin }
    : { name: b.businessName, phone, line1: b.line1, line2: b.line2, city: b.city, state: b.state, pincode: b.pincode, gstin: b.gstin };

  try {
    const order = await createOrder(s.uid, quote, ship, d.paymentMethod, {
      businessId: b.id, poNumber: d.poNumber, creditDays: b.creditDays, needsEwayBill: quote.needsEwayBill, advancePaise,
    }, { utm: await orderAttributionFromCookie() });
    return NextResponse.json({ ok: true, number: order.number, next: d.paymentMethod === "ONLINE" ? `/pay/${order.number}` : `/b2b/orders/${order.number}` });
  } catch (e) {
    if (e instanceof Error && e.message === "OUT_OF_STOCK") return NextResponse.json({ error: "Some stock just sold out. Please review quantities." }, { status: 409 });
    if (e instanceof Error && e.message === "CREDIT_CHANGED") return NextResponse.json({ error: "Your available credit changed. Please check your statement and try again." }, { status: 409 });
    throw e;
  }
}
