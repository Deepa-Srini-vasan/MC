import { NextResponse } from "next/server";
import { limitRequestShared } from "@/lib/rateLimit";
import { signUp } from "@/lib/newsletter";
import { getLocale } from "@/i18n/server";

export async function POST(req: Request) {
  const limited = await limitRequestShared(req, "newsletter");
  if (limited) return limited;
  const body = await req.json().catch(() => ({}));
  if (body.consent !== true || typeof body.email !== "string" || body.website) return NextResponse.json({ error: "bad" }, { status: 400 });
  const ok = await signUp(body.email, await getLocale().catch(() => "en"));
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "bad" }, { status: 400 });
}
