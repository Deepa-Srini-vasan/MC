import { NextResponse } from "next/server";
import { readSession } from "@/lib/auth/auth";
import { limitRequest } from "@/lib/core/rateLimit";
import { cleanLines, sameTotal } from "@/lib/auth/oneTapRules";
import { oneTapPrice, oneTapReadiness, oneTapShow } from "@/lib/auth/oneTap";
import { POST as placeOrder } from "../../orders/route";

/**
 * One-tap checkout.
 *  GET  → is one tap available for the signed-in customer, and to which address.
 *  POST { lines, preview: true } → the total and payment method for these lines.
 *  POST { lines, expectTotalPaise, confirmSimilar? } → places the order (through the normal order
 *       route, so every check there still runs) only if the total is still exactly what was shown.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const r = await oneTapReadiness((await readSession())?.uid);
  if (!r.ok) return NextResponse.json({ ready: false, reason: r.reason });
  return NextResponse.json({ ready: true, ...oneTapShow(r) });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { lines?: unknown; preview?: unknown; expectTotalPaise?: unknown; confirmSimilar?: unknown } | null;
  const preview = body?.preview === true;
  // Placing is rate-limited by the order route itself; this only guards the pricing work.
  const limited = limitRequest(req, "cartQuote");
  if (limited) return limited;
  const lines = cleanLines(body?.lines);
  if (!lines) return NextResponse.json({ error: "Please check your items", code: "bad_lines" }, { status: 400 });
  const r = await oneTapReadiness((await readSession())?.uid);
  if (!r.ok) return NextResponse.json({ ready: false, reason: r.reason, error: "One-tap buying isn't available. Please use checkout.", code: "one_tap_unavailable" }, { status: preview ? 200 : 409 });

  const { method, quote } = await oneTapPrice(r, lines);
  const summary = { ready: true, ...oneTapShow(r), method, totalPaise: quote.totalPaise, items: quote.lines.reduce((s, l) => s + l.qty, 0), problems: quote.problems };
  if (preview) return NextResponse.json(summary);
  if (!quote.lines.length || quote.problems.length) return NextResponse.json({ ...summary, error: quote.problems.join(". ") || "These items are out of stock", code: "problems" }, { status: 409 });
  if (!sameTotal(body?.expectTotalPaise, quote.totalPaise)) {
    return NextResponse.json({ ...summary, error: "The total has changed. Check the new amount and tap again.", code: "price_changed" }, { status: 409 });
  }

  // The normal order route does the rest (stock, offers, COD risk, duplicates, attribution) with the same session.
  const a = r.address;
  const forwarded = new Request(new URL("/api/orders", req.url), {
    method: "POST",
    headers: (() => { const h = new Headers(req.headers); h.delete("content-length"); h.set("content-type", "application/json"); return h; })(),
    body: JSON.stringify({
      lines, paymentMethod: method, saveAddress: false, confirmSimilar: body?.confirmSimilar === true,
      address: { name: a.name, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, state: a.state, pincode: a.pincode },
    }),
  });
  return placeOrder(forwarded);
}
