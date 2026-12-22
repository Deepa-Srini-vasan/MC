import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { normalisePhone } from "@/lib/auth/auth";
import { INDIAN_STATES } from "@/lib/shipping/shipping";
import { notify } from "@/lib/messaging/notify";

const schema = z.object({
  type: z.enum(["DISTRIBUTOR", "RETAILER", "CORPORATE_GIFTING", "INSTITUTION"]),
  name: z.string().trim().min(2, "Enter your name").max(80),
  phone: z.string(),
  email: z.string().trim().email("Enter a valid email").optional().or(z.literal("")),
  company: z.string().trim().min(2, "Enter your company or organisation").max(120),
  city: z.string().trim().min(2, "Enter your city").max(60),
  state: z.string().refine((s) => INDIAN_STATES.includes(s), "Choose a state"),
  message: z.string().trim().max(1000).optional(),
  website: z.string().max(0).optional(), // honeypot: real people leave this empty
});

export async function POST(req: Request) {
  const raw = await req.json().catch(() => null);
  // Spam trap: bots fill the hidden "website" field. Pretend it worked and store nothing.
  if (raw && typeof raw.website === "string" && raw.website.length > 0) return NextResponse.json({ ok: true });
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Please check the form" }, { status: 400 });
  const { website: _hp, ...d } = parsed.data;
  void _hp;
  const phone = normalisePhone(d.phone);
  if (!phone) return NextResponse.json({ error: "Enter a valid 10-digit mobile number" }, { status: 400 });
  const recent = await db.lead.count({ where: { phone, createdAt: { gt: new Date(Date.now() - 86400000) } } });
  if (recent >= 3) return NextResponse.json({ ok: true }); // quietly ignore repeats
  await db.lead.create({ data: { ...d, phone, email: d.email || null, message: d.message || null } });
  await notify("EMAIL", "sales-team", "b2b_new_lead", `New ${d.type.toLowerCase()} enquiry from ${d.company}, ${d.city} (${d.state}).`);
  return NextResponse.json({ ok: true });
}
