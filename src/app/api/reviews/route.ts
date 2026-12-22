import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { readSession } from "@/lib/auth/auth";
import { saveImage, deleteImage } from "@/lib/content/uploads";
import { limitRequest } from "@/lib/core/rateLimit";

const schema = z.object({
  productId: z.string().min(1),
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().max(80).optional().nullable(),
  body: z.string().trim().min(10).max(1000),
});
const MAX_PHOTOS = 3;

export async function POST(req: Request) {
  const limited = limitRequest(req, "reviews");
  if (limited) return limited;
  const s = await readSession();
  if (!s) return NextResponse.json({ error: "Please log in to write a review", code: "review_login" }, { status: 401 });
  const fd = await req.formData().catch(() => null);
  if (!fd) return NextResponse.json({ error: "Please try again", code: "try_again" }, { status: 400 });
  const parsed = schema.safeParse({ productId: fd.get("productId"), rating: fd.get("rating"), title: fd.get("title") || null, body: fd.get("body") });
  if (!parsed.success) return NextResponse.json({ error: "Please add a rating and at least 10 characters", code: "review_too_short" }, { status: 400 });
  const d = parsed.data;

  const product = await db.product.findUnique({ where: { id: d.productId } });
  if (!product) return NextResponse.json({ error: "Product not found", code: "product_not_found" }, { status: 404 });
  if (await db.review.count({ where: { userId: s.uid, productId: d.productId } })) {
    return NextResponse.json({ error: "You have already reviewed this product", code: "review_already" }, { status: 409 });
  }
  const files = fd.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_PHOTOS) return NextResponse.json({ error: `Add up to ${MAX_PHOTOS} photos` }, { status: 400 });

  const saved: Awaited<ReturnType<typeof saveImage>>[] = [];
  try {
    for (const f of files) saved.push(await saveImage(f));
  } catch (e) {
    await Promise.all(saved.map((x) => deleteImage(x.fileName)));
    return NextResponse.json({ error: e instanceof Error ? e.message : "Photo upload failed" }, { status: 400 });
  }

  const bought = await db.orderItem.count({ where: { variant: { productId: d.productId }, order: { userId: s.uid, status: "DELIVERED" } } });
  await db.review.create({
    data: {
      productId: d.productId, userId: s.uid, rating: d.rating, title: d.title || null, body: d.body,
      verifiedPurchase: bought > 0,
      photos: { create: saved },
    },
  });
  return NextResponse.json({ ok: true, photos: saved.length });
}
