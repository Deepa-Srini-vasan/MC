import { NextResponse } from "next/server";
import { z } from "zod";
import { currentBusiness, canOrder } from "@/lib/b2b/b2b";
import { normalisePhone } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";

/** Saved delivery sites of the signed-in business (QA-028). Same state as the registered address. */
const MAX_SITES = 30;
const schema = z.object({
  label: z.string().trim().min(2).max(60),
  name: z.string().trim().min(2).max(80),
  phone: z.string(),
  line1: z.string().trim().min(5).max(160),
  line2: z.string().trim().max(160).optional().nullable(),
  city: z.string().trim().min(2).max(60),
  pincode: z.string().regex(/^[1-9]\d{5}$/),
});

async function business() {
  const b = await currentBusiness();
  return b && b.status === "APPROVED" ? b : null;
}

export async function GET() {
  const b = await business();
  if (!b) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  return NextResponse.json({ sites: await db.businessSite.findMany({ where: { businessId: b.id }, orderBy: { label: "asc" } }) });
}

export async function POST(req: Request) {
  const b = await business();
  if (!b || !canOrder(b)) return NextResponse.json({ error: "Your role can't add delivery sites. Ask the account owner." }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please fill in the site name, receiver, phone, address, city and 6-digit pincode." }, { status: 400 });
  const phone = normalisePhone(parsed.data.phone);
  if (!phone) return NextResponse.json({ error: "Enter a 10-digit mobile number for the receiver." }, { status: 400 });
  if ((await db.businessSite.count({ where: { businessId: b.id } })) >= MAX_SITES) return NextResponse.json({ error: `You can save up to ${MAX_SITES} sites. Remove one first.` }, { status: 400 });
  const site = await db.businessSite.create({ data: { ...parsed.data, line2: parsed.data.line2 || null, phone, businessId: b.id } });
  return NextResponse.json({ ok: true, site });
}

export async function DELETE(req: Request) {
  const b = await business();
  if (!b || !canOrder(b)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const r = await db.businessSite.deleteMany({ where: { id, businessId: b.id } });
  return r.count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
