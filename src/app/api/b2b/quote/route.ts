import { NextResponse } from "next/server";
import { currentBusiness, quoteB2B } from "@/lib/b2b/b2b";

export async function POST(req: Request) {
  const b = await currentBusiness();
  if (!b || b.status !== "APPROVED") return NextResponse.json({ error: "Business account not approved" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const lines = Array.isArray(body.lines) ? body.lines.slice(0, 200) : [];
  return NextResponse.json(await quoteB2B(lines, b));
}
