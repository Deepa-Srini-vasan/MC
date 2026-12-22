import { NextResponse } from "next/server";
import { z } from "zod";
import { currentUser } from "@/lib/auth/auth";
import { saveImage, deleteImage } from "@/lib/content/uploads";
import { createReturnRequest, ReturnError, MAX_PHOTOS, MAX_PHOTO_BYTES, RETURN_REASONS, RETURN_TYPES } from "@/lib/orders/returns";
import { limitRequest } from "@/lib/core/rateLimit";

const schema = z.object({
  orderNumber: z.string().trim().min(1).max(40),
  type: z.enum(RETURN_TYPES, { message: "Choose refund, replacement or exchange" }),
  reason: z.enum(RETURN_REASONS, { message: "Choose a reason" }),
  note: z.string().trim().max(1000, "Please keep the note under 1000 characters").optional(),
  resolution: z.enum(["REFUND_SOURCE", "REFUND_BANK", "POINTS", "REPLACEMENT"]).optional(),
  upi: z.string().trim().max(256).optional(),
  unopened: z.string().optional(),
  items: z
    .array(z.object({ orderItemId: z.string().min(1), qty: z.number().int().min(0).max(999), exchangeVariantId: z.string().nullable().optional() }))
    .min(1, "Choose at least one item")
    .max(50),
});

/** Customer raises a return / replacement / exchange request (multipart form with photos). */
export async function POST(req: Request) {
  const limited = limitRequest(req, "returns");
  if (limited) return limited;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Please log in again to continue", code: "login_again" }, { status: 401 });
  const fd = await req.formData().catch(() => null);
  if (!fd) return NextResponse.json({ error: "Please try again", code: "try_again" }, { status: 400 });

  let items: unknown = [];
  try {
    items = JSON.parse(String(fd.get("items") ?? "[]"));
  } catch {
    return NextResponse.json({ error: "Choose the items again and retry", code: "return_choose_items_again" }, { status: 400 });
  }
  const parsed = schema.safeParse({
    orderNumber: fd.get("orderNumber"),
    type: fd.get("type"),
    reason: fd.get("reason"),
    note: fd.get("note") || undefined,
    resolution: fd.get("resolution") || undefined,
    upi: fd.get("upi") || undefined,
    unopened: fd.get("unopened") || undefined,
    items,
  });
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Please check the form" }, { status: 400 });
  const d = parsed.data;
  if (d.reason === "CHANGED_MIND" && d.unopened !== "yes") {
    return NextResponse.json({ error: "For food safety, opened packs can't be returned for a change of mind. Please confirm the pack is unopened.", code: "return_opened_pack" }, { status: 400 });
  }

  const files = fd.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_PHOTOS) return NextResponse.json({ error: `Add up to ${MAX_PHOTOS} photos` }, { status: 400 });
  if (files.some((f) => f.size > MAX_PHOTO_BYTES)) return NextResponse.json({ error: "Each photo must be under 5 MB", code: "photo_too_big" }, { status: 400 });

  const saved: Awaited<ReturnType<typeof saveImage>>[] = [];
  try {
    for (const f of files) saved.push(await saveImage(f));
  } catch (e) {
    await Promise.all(saved.map((x) => deleteImage(x.fileName)));
    return NextResponse.json({ error: e instanceof Error ? e.message : "Photo upload failed" }, { status: 400 });
  }

  try {
    const r = await createReturnRequest(user.id, d.orderNumber, {
      type: d.type,
      reason: d.reason,
      note: d.note || null,
      resolution: d.resolution ?? (d.type === "RETURN" ? "REFUND_SOURCE" : "REPLACEMENT"),
      refundUpi: d.upi || null,
      items: d.items.map((i) => ({ orderItemId: i.orderItemId, qty: i.qty, exchangeVariantId: i.exchangeVariantId ?? null })),
      photos: saved,
    });
    return NextResponse.json({ ok: true, number: r.number });
  } catch (e) {
    await Promise.all(saved.map((x) => deleteImage(x.fileName)));
    if (e instanceof ReturnError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("return request failed", e);
    return NextResponse.json({ error: "We couldn't save your request. Please try again.", code: "return_save_failed" }, { status: 500 });
  }
}
