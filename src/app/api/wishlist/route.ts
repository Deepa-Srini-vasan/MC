import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { currentUser } from "@/lib/auth/auth";
import { limitRequest } from "@/lib/core/rateLimit";

export const dynamic = "force-dynamic";
const MAX_ITEMS = 200;

const idsOf = async (userId: string) =>
  (await db.wishlistItem.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { productId: true } })).map((w) => w.productId);

/** The signed-in customer's wishlist product ids (guests get loggedIn: false). */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ loggedIn: false, ids: [] }, { headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ loggedIn: true, ids: await idsOf(user.id) }, { headers: { "Cache-Control": "no-store" } });
}

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("toggle"), productId: z.string().min(1).max(40), on: z.boolean().optional() }),
  z.object({ action: z.literal("merge"), productIds: z.array(z.string().min(1).max(40)).max(100) }),
]);

/** toggle: add/remove one product (`on` sets it explicitly). merge: add a guest list saved in the browser. */
export async function POST(req: Request) {
  const limited = limitRequest(req, "wishlist");
  if (limited) return limited;
  if (!req.headers.get("content-type")?.includes("application/json")) return NextResponse.json({ error: "Bad request", code: "bad_request" }, { status: 415 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Please log in to save your wishlist", code: "wishlist_login" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request", code: "bad_request" }, { status: 400 });
  const d = parsed.data;

  if (d.action === "toggle") {
    const key = { userId_productId: { userId: user.id, productId: d.productId } };
    const existing = await db.wishlistItem.findUnique({ where: key });
    const on = d.on ?? !existing;
    if (on && !existing) {
      const product = await db.product.findFirst({ where: { id: d.productId, ...visibleProductWhere() }, select: { id: true } });
      if (!product) return NextResponse.json({ error: "Product not found", code: "product_not_found" }, { status: 404 });
      if ((await db.wishlistItem.count({ where: { userId: user.id } })) >= MAX_ITEMS) {
        return NextResponse.json({ error: "Your wishlist is full", code: "wishlist_full" }, { status: 409 });
      }
      await db.wishlistItem.upsert({ where: key, update: {}, create: { userId: user.id, productId: d.productId } });
    } else if (!on && existing) {
      await db.wishlistItem.deleteMany({ where: { userId: user.id, productId: d.productId } });
    }
    return NextResponse.json({ ok: true, on });
  }

  const have = new Set(await idsOf(user.id));
  const wanted = [...new Set(d.productIds)].filter((id) => !have.has(id));
  if (wanted.length) {
    const live = await db.product.findMany({ where: { id: { in: wanted }, ...visibleProductWhere() }, select: { id: true } });
    const liveIds = new Set(live.map((p) => p.id));
    // Keep the guest list's order (most recent first) and respect the size cap.
    const add = wanted.filter((id) => liveIds.has(id)).slice(0, Math.max(0, MAX_ITEMS - have.size));
    const base = Date.now();
    for (const [i, productId] of add.entries()) {
      await db.wishlistItem.upsert({
        where: { userId_productId: { userId: user.id, productId } },
        update: {},
        create: { userId: user.id, productId, createdAt: new Date(base - i) },
      });
    }
  }
  return NextResponse.json({ ok: true, ids: await idsOf(user.id) });
}
