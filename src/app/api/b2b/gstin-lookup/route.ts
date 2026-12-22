import { NextResponse } from "next/server";
import { readSession } from "@/lib/auth/auth";
import { validateGstin } from "@/lib/finance/gstin";
import { gstStatusLabel, lookupGstin } from "@/lib/finance/gstinLookup";
import { limitKeyShared } from "@/lib/core/rateLimit";

/**
 * Business sign-up form: shows the GST portal's legal name for a GSTIN as it is typed.
 * Logged-in users only, rate-limited per user. { result: "off" } when the lookup isn't set up.
 */
export async function POST(req: Request) {
  const s = await readSession();
  if (!s) return NextResponse.json({ error: "Please log in first" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { gstin?: unknown } | null;
  const gstin = typeof body?.gstin === "string" ? body.gstin.trim().toUpperCase() : "";
  const g = validateGstin(gstin);
  if (!g.ok) return NextResponse.json({ result: "invalid", error: g.error }, { status: 400 });
  const wait = await limitKeyShared("gstinLookup", s.uid);
  if (wait) return NextResponse.json({ error: `Too many lookups. Please wait ${Math.ceil(wait / 60)} min.`, code: "gstin_lookup_busy" }, { status: 429, headers: { "Retry-After": String(wait) } });

  const r = await lookupGstin(gstin);
  if (r.result === "found") {
    const d = r.details;
    return NextResponse.json({ result: "found", legalName: d.legalName, tradeName: d.tradeName, status: gstStatusLabel(d.status), active: d.active });
  }
  if (r.result === "not-found") return NextResponse.json({ result: "not-found", error: "The GST portal has no record of this GSTIN. Please check the number.", code: "gstin_not_on_portal" });
  // off / error: the form just says staff will check it.
  return NextResponse.json({ result: r.result });
}
