import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { readSession, normalisePhone } from "@/lib/auth/auth";
import { createSubscription } from "@/lib/orders/subscriptions";
import { checkPincode, INDIAN_STATES } from "@/lib/shipping/shipping";

const schema = z.object({
  items: z.array(z.object({ variantId: z.string(), qty: z.number().int().min(1).max(20) })).min(1).max(20),
  frequencyDays: z.number().int(),
  addressId: z.string().optional(),
  address: z
    .object({
      name: z.string().trim().min(2).max(80), phone: z.string(), line1: z.string().trim().min(5).max(160),
      line2: z.string().trim().max(160).optional().nullable(), city: z.string().trim().min(2).max(60),
      state: z.string().refine((s) => INDIAN_STATES.includes(s), "Choose a state"),
      pincode: z.string().regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit pincode"),
    })
    .optional(),
});

export async function POST(req: Request) {
  const s = await readSession();
  if (!s) return NextResponse.json({ error: "Please log in to subscribe", code: "subscription_login" }, { status: 401 });
  if ((await db.user.findUnique({ where: { id: s.uid }, select: { blocked: true } }))?.blocked) {
    return NextResponse.json({ error: "This account is on hold. Please contact support.", code: "account_on_hold" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Please check your details" }, { status: 400 });
  const d = parsed.data;

  let ship = d.address ? { ...d.address, line2: d.address.line2 ?? null } : null;
  if (d.addressId) {
    const a = await db.address.findFirst({ where: { id: d.addressId, userId: s.uid } });
    if (a) ship = { name: a.name, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, state: a.state, pincode: a.pincode };
  }
  if (!ship) return NextResponse.json({ error: "Add a delivery address", code: "subscription_add_address" }, { status: 400 });
  const phone = normalisePhone(ship.phone);
  if (!phone) return NextResponse.json({ error: "Enter a valid 10-digit mobile number", code: "phone_invalid" }, { status: 400 });
  if (!(await checkPincode(ship.pincode)).serviceable) return NextResponse.json({ error: "We don't deliver to this pincode yet", code: "pincode_not_serviceable" }, { status: 400 });
  if (d.address) {
    const exists = await db.address.findFirst({ where: { userId: s.uid, line1: ship.line1, pincode: ship.pincode } });
    if (!exists) await db.address.create({ data: { ...ship, phone, userId: s.uid, isDefault: !(await db.address.count({ where: { userId: s.uid, isDefault: true } })) } });
  }

  try {
    const { order } = await createSubscription(s.uid, d.items, d.frequencyDays, { ...ship, phone });
    return NextResponse.json({ ok: true, next: `/pay/${order.number}` });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not start the subscription" }, { status: 400 });
  }
}
