import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { hit, clientIp } from "@/lib/core/rateLimit";
import { BOT_UA } from "@/lib/content/articles";

/**
 * "Was this helpful?" on a published answer. The browser remembers its own votes
 * (localStorage); here each address gets one vote per question per day and 30 votes per 10 minutes.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === "string" && /^[a-z0-9]{10,40}$/i.test(body.id) ? body.id : null;
  if (!id) return NextResponse.json({ error: "Not found", code: "not_found" }, { status: 404 });
  if (BOT_UA.test(req.headers.get("user-agent") ?? "")) return NextResponse.json({ ok: true });
  const ip = clientIp(req.headers);
  if (hit(`qa-helpful:${ip}`, 30, 10 * 60_000)) return NextResponse.json({ error: "Too many votes. Please wait a little.", code: "vote_too_many" }, { status: 429 });
  if (hit(`qa-helpful:${ip}:${id}`, 1, 24 * 3600_000)) return NextResponse.json({ ok: true, counted: false });
  const r = await db.productQuestion.updateMany({ where: { id, status: "PUBLISHED" }, data: { helpful: { increment: 1 } } });
  if (!r.count) return NextResponse.json({ error: "Not found", code: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, counted: true });
}
