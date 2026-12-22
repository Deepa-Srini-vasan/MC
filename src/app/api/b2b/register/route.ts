import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { readSession } from "@/lib/auth/auth";
import { validateGstin } from "@/lib/finance/gstin";
import { gstStatusLabel, lookupGstin } from "@/lib/finance/gstinLookup";
import { isTier } from "@/lib/b2b/b2b";
import { notify } from "@/lib/messaging/notify";

const schema = z.object({
  businessName: z.string().trim().min(2, "Enter your business name").max(120),
  contactName: z.string().trim().min(2, "Enter a contact name").max(80),
  email: z.string().trim().email("Enter a valid email"),
  gstin: z.string().trim().toUpperCase(),
  fssaiNo: z.string().trim().regex(/^$|^\d{14}$/, "FSSAI licence number has 14 digits").optional(),
  tier: z.string().refine(isTier, "Choose a business type"),
  line1: z.string().trim().min(5, "Enter the business address").max(160),
  line2: z.string().trim().max(160).optional(),
  city: z.string().trim().min(2, "Enter the city").max(60),
  pincode: z.string().regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit pincode"),
});

export async function POST(req: Request) {
  const s = await readSession();
  if (!s) return NextResponse.json({ error: "Please log in with your mobile number first" }, { status: 401 });
  if (await db.businessMember.findUnique({ where: { userId: s.uid } })) {
    return NextResponse.json({ error: "This mobile number is already a team member of a business account" }, { status: 409 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Please check the form" }, { status: 400 });
  const d = parsed.data;

  const g = validateGstin(d.gstin);
  if (!g.ok) return NextResponse.json({ error: g.error }, { status: 400 });

  const existing = await db.businessAccount.findUnique({ where: { userId: s.uid } });
  if (existing && existing.status !== "REJECTED") {
    return NextResponse.json({ error: "You have already registered a business with this mobile number" }, { status: 409 });
  }
  const gstClash = await db.businessAccount.findUnique({ where: { gstin: d.gstin } });
  if (gstClash && gstClash.userId !== s.uid) {
    return NextResponse.json({ error: "This GSTIN is already registered. Ask the account owner to add you, or contact us." }, { status: 409 });
  }

  // Live check on the GST portal (when the Masters India keys are set). A GSTIN the portal doesn't know,
  // or one that is cancelled/suspended, is refused; if the service is off or down, staff check by hand.
  const live = await lookupGstin(d.gstin);
  if (live.result === "not-found") {
    return NextResponse.json({ error: "The GST portal has no record of this GSTIN. Please check the number.", code: "gstin_not_on_portal" }, { status: 400 });
  }
  if (live.result === "found" && !live.details.active) {
    return NextResponse.json({ error: `This GSTIN is ${gstStatusLabel(live.details.status).toLowerCase()} on the GST portal. Please use an active GSTIN.`, code: "gstin_not_active" }, { status: 400 });
  }
  const gst = live.result === "found"
    ? { gstLegalName: live.details.legalName, gstTradeName: live.details.tradeName, gstStatus: live.details.status, gstCheckedAt: new Date() }
    : { gstLegalName: null, gstTradeName: null, gstStatus: null, gstCheckedAt: null };

  const data = {
    ...gst,
    businessName: d.businessName, contactName: d.contactName, email: d.email, gstin: d.gstin, fssaiNo: d.fssaiNo || null,
    tier: d.tier, line1: d.line1, line2: d.line2 || null, city: d.city, pincode: d.pincode,
    state: g.state, // place of supply comes from the GSTIN state code
    status: "PENDING", statusNote: null,
  };
  const b = existing
    ? await db.businessAccount.update({ where: { id: existing.id }, data })
    : await db.businessAccount.create({ data: { ...data, userId: s.uid } });
  await db.user.update({ where: { id: s.uid }, data: { name: d.contactName, email: d.email } });

  await notify("EMAIL", "sales-team", "b2b_new_application", `New business application: ${b.businessName} (${b.tier}, ${b.city}, ${b.state}). GSTIN ${b.gstin}.`);
  return NextResponse.json({ ok: true });
}
