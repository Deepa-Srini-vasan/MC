import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { applyTrackingEvents } from "@/lib/shipping/courier/sync";
import { normaliseShiprocketStatus, parseShiprocketDate, scansToEvents } from "@/lib/shipping/courier/shiprocket";
import type { TrackEvent } from "@/lib/shipping/courier/types";

/**
 * Shiprocket tracking webhook (Shiprocket panel → Settings → API → Webhooks).
 * Shiprocket sends the token you enter there in the `x-api-key` header; set the same value as
 * SHIPROCKET_WEBHOOK_TOKEN. Requests without the right token are rejected.
 * TODO(verify): header name and payload fields (awb, current_status, current_timestamp, scans[])
 * against the current Shiprocket webhook docs. Shiprocket also refuses webhook URLs containing
 * words like "shiprocket", "kartrocket", "sr" or "kr", which this path avoids.
 */
function tokenOk(got: string | null) {
  const want = process.env.SHIPROCKET_WEBHOOK_TOKEN;
  if (!want || !got) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Payload = {
  awb?: string | number;
  current_status?: string;
  shipment_status?: string;
  current_timestamp?: string;
  scans?: { date?: string; activity?: string; location?: string; "sr-status"?: string | number; "sr-status-label"?: string }[];
};

export async function POST(req: Request) {
  if (!process.env.SHIPROCKET_WEBHOOK_TOKEN) return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  if (!tokenOk(req.headers.get("x-api-key"))) return NextResponse.json({ error: "Not allowed" }, { status: 401 });

  let body: Payload;
  try {
    body = (await req.json()) as Payload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const awb = String(body.awb ?? "").trim();
  if (!awb) return NextResponse.json({ ok: true, ignored: "no awb" });

  const order = await db.order.findFirst({ where: { awb, shipProvider: "SHIPROCKET" }, select: { id: true } });
  // Reply 200 for unknown AWBs so Shiprocket doesn't keep retrying (e.g. orders created in its panel).
  if (!order) return NextResponse.json({ ok: true, ignored: "unknown awb" });

  const events: TrackEvent[] = scansToEvents(Array.isArray(body.scans) ? body.scans : []);
  const current = String(body.current_status ?? body.shipment_status ?? "").trim();
  const at = parseShiprocketDate(body.current_timestamp);
  if (current && at && !events.some((e) => +e.at === +at)) {
    events.push({ code: normaliseShiprocketStatus(current), status: current.slice(0, 120), at });
  }
  try {
    const r = await applyTrackingEvents(order.id, events);
    return NextResponse.json({ ok: true, added: r.added });
  } catch (e) {
    console.error("shipping webhook failed", awb, e);
    return NextResponse.json({ error: "Could not process" }, { status: 500 });
  }
}
