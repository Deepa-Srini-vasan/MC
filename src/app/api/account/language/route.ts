import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { readSession } from "@/lib/auth/auth";
import { isLocale } from "@/i18n/config";

/**
 * Saves the storefront language a logged-in customer picked (language switcher) on their account,
 * so WhatsApp/SMS can use it (src/lib/messaging/notify.ts). Logged out: nothing to save (the cookie is enough).
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { language?: unknown } | null;
  const language = body?.language;
  if (!isLocale(language)) return NextResponse.json({ error: "Unknown language", code: "bad_request" }, { status: 400 });
  const session = await readSession();
  // Customers only: staff accounts keep their own setting (Admin → profile).
  if (!session || session.role !== "CUSTOMER") return NextResponse.json({ ok: true, saved: false });
  await db.user.update({ where: { id: session.uid }, data: { language } }).catch(() => null);
  return NextResponse.json({ ok: true, saved: true });
}
