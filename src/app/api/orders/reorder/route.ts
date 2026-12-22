import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { isProductVisible } from "@/lib/catalog/catalog";
import { readSession } from "@/lib/auth/auth";

const schema = z.object({
  number: z.string().trim().max(30),
  /** What's already in the browser cart, so re-added quantities never go past the stock. */
  cart: z.array(z.object({ variantId: z.string().max(40), qty: z.number().int().min(0).max(50) })).max(50).optional(),
});

export type ReorderResponse = {
  lines: { variantId: string; qty: number }[];
  skipped: { name: string; reason: string }[];
  message: string | null;
};

/**
 * "Buy again": the customer's own order → cart lines for everything still on sale and in stock,
 * with quantities capped to what's on the shelf. Prices are not returned; the cart re-prices on the server.
 */
export async function POST(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "Please log in to buy again", code: "login_to_reorder" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Order not found", code: "order_not_found" }, { status: 400 });
  const { number, cart = [] } = parsed.data;

  const order = await db.order.findFirst({
    where: { number: number.toUpperCase(), userId: session.uid },
    select: { items: { select: { variantId: true, qty: true, productName: true, variantLabel: true } } },
  });
  if (!order) return NextResponse.json({ error: "Order not found", code: "order_not_found" }, { status: 404 });

  // Same variant on several lines (e.g. a replacement) → one line.
  const wanted = new Map<string, { qty: number; name: string }>();
  for (const i of order.items) {
    const w = wanted.get(i.variantId) ?? { qty: 0, name: `${i.productName} (${i.variantLabel})` };
    w.qty += i.qty;
    wanted.set(i.variantId, w);
  }
  const inCart = new Map<string, number>();
  for (const l of cart) inCart.set(l.variantId, (inCart.get(l.variantId) ?? 0) + l.qty);

  const now = new Date();
  const variants = await db.variant.findMany({
    where: { id: { in: [...wanted.keys()] } },
    select: {
      id: true, isActive: true, product: { select: { isActive: true, publishAt: true, unpublishAt: true, category: { select: { isActive: true, parent: { select: { isActive: true } } } } } },
      batches: { where: { expiryDate: { gt: now }, qtyOnHand: { gt: 0 }, recalledAt: null }, select: { qtyOnHand: true } },
    },
  });
  const byId = new Map(variants.map((v) => [v.id, v]));

  const lines: ReorderResponse["lines"] = [];
  const skipped: ReorderResponse["skipped"] = [];
  for (const [variantId, w] of wanted) {
    const v = byId.get(variantId);
    if (!v || !v.isActive || !isProductVisible(v.product, now)) { skipped.push({ name: w.name, reason: "no longer sold" }); continue; }
    const stock = v.batches.reduce((s, b) => s + b.qtyOnHand, 0);
    const room = Math.min(stock, 50) - (inCart.get(variantId) ?? 0);
    if (stock <= 0) { skipped.push({ name: w.name, reason: "out of stock" }); continue; }
    if (room <= 0) { skipped.push({ name: w.name, reason: "already in your cart" }); continue; }
    const qty = Math.min(w.qty, room);
    if (qty < w.qty) skipped.push({ name: w.name, reason: `only ${qty} added (that's all we have)` });
    lines.push({ variantId, qty });
  }

  const message = skipped.length
    ? `${lines.length ? "Added what we could. " : "Nothing could be added. "}${skipped.map((s) => `${s.name}: ${s.reason}`).join("; ")}.`
    : null;
  return NextResponse.json({ lines, skipped, message } satisfies ReorderResponse);
}
