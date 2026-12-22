import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { currentUser, normalisePhone } from "@/lib/auth/auth";
import { subscribeStockAlert, unsubscribeStockAlert } from "@/lib/catalog/backInStock";
import { limitRequest } from "@/lib/core/rateLimit";

/**
 * Back-in-stock alerts.
 * POST   { variantId, phone? }  ask to be told when a pack is back (logged-in shoppers use their own number)
 * DELETE { variantId?, phone? } cancel a waiting alert (logged-in shoppers may cancel all of theirs)
 * No OTP is asked, so requests are rate-limited per IP and per phone number.
 */

const IP_WINDOW_MS = 10 * 60_000;
const IP_LIMIT = 15;
const PHONE_HOURLY_LIMIT = 10;
const hits = new Map<string, number[]>();

function ipOf(req: Request) {
  return (req.headers.get("x-forwarded-for")?.split(",")[0] || req.headers.get("x-real-ip") || "local").trim();
}

/** Simple in-memory limiter (per server process). */
function tooManyFromIp(ip: string) {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < IP_WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < IP_WINDOW_MS)) hits.delete(k);
  return list.length > IP_LIMIT;
}

const tooMany = () => NextResponse.json({ error: "Too many requests. Please try again in a few minutes.", code: "too_many_requests" }, { status: 429 });

const postSchema = z.object({ variantId: z.string().min(1).max(40), phone: z.string().max(20).optional(), website: z.string().optional() });
const deleteSchema = z.object({ variantId: z.string().min(1).max(40).optional(), phone: z.string().max(20).optional() });

export async function POST(req: Request) {
  const limited = limitRequest(req, "stockAlerts");
  if (limited) return limited;
  const parsed = postSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please choose a pack size", code: "stock_alert_choose_pack" }, { status: 400 });
  const { variantId, website } = parsed.data;
  if (website) return NextResponse.json({ ok: true, status: "added" }); // spam trap
  if (tooManyFromIp(ipOf(req))) return tooMany();

  const user = await currentUser();
  const phone = user ? user.phone : normalisePhone(parsed.data.phone ?? "");
  if (!phone) return NextResponse.json({ error: "Enter a valid 10-digit mobile number", code: "phone_invalid" }, { status: 400 });
  if (!user) {
    const recent = await db.stockAlert.count({ where: { phone, createdAt: { gt: new Date(Date.now() - 3600_000) } } });
    if (recent >= PHONE_HOURLY_LIMIT) return tooMany();
  }

  const r = await subscribeStockAlert(variantId, phone, user?.id ?? null);
  if (!r.ok) return NextResponse.json({ error: r.error, status: r.status }, { status: r.status === "not_found" ? 404 : 409 });
  return NextResponse.json({ ok: true, status: r.status, phoneHint: `••••••${phone.slice(-4)}` });
}

export async function DELETE(req: Request) {
  const limited = limitRequest(req, "stockAlerts");
  if (limited) return limited;
  const parsed = deleteSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Something went wrong. Please try again.", code: "something_wrong" }, { status: 400 });
  if (tooManyFromIp(ipOf(req))) return tooMany();
  const user = await currentUser();
  const phone = user ? user.phone : normalisePhone(parsed.data.phone ?? "");
  if (!phone) return NextResponse.json({ error: "Enter a valid 10-digit mobile number", code: "phone_invalid" }, { status: 400 });
  // Without a login, only one pack at a time can be cancelled.
  if (!user && !parsed.data.variantId) return NextResponse.json({ error: "Choose which alert to cancel", code: "stock_alert_choose_which" }, { status: 400 });
  const removed = await unsubscribeStockAlert(phone, parsed.data.variantId);
  return NextResponse.json({ ok: true, removed });
}
