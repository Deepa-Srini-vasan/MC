import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import { visibleProductWhere } from "@/lib/catalog/catalog";
import { hit, clientIp } from "@/lib/core/rateLimit";

const schema = z.object({
  productId: z.string().min(1).max(40),
  question: z.string().transform((s) => s.replace(/\s+/g, " ").trim()).pipe(z.string().min(10).max(300)),
});
const PER_DAY = 5;

/** A signed-in customer asks a question about a product. It waits for staff to answer (PENDING). */
export async function POST(req: Request) {
  // Per address as well as per account (in-memory; see src/lib/core/rateLimit.ts).
  if (hit(`qa-ask:${clientIp(req.headers)}`, 20, 60 * 60_000)) {
    return NextResponse.json({ error: "Too many questions from here. Please try again later.", code: "question_too_many" }, { status: 429 });
  }
  const user = await currentUser();
  if (!user || user.role !== "CUSTOMER") return NextResponse.json({ error: "Please log in to ask a question", code: "question_login" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please write a question of 10 to 300 characters", code: "question_length" }, { status: 400 });
  const { productId, question } = parsed.data;

  const recent = await db.productQuestion.count({ where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 24 * 3600_000) } } });
  if (recent >= PER_DAY) return NextResponse.json({ error: `You can ask up to ${PER_DAY} questions a day. Please try again tomorrow.` }, { status: 429 });
  const product = await db.product.findFirst({ where: { id: productId, ...visibleProductWhere() }, select: { id: true } });
  if (!product) return NextResponse.json({ error: "Product not found", code: "product_not_found" }, { status: 404 });
  const dupe = await db.productQuestion.findFirst({ where: { userId: user.id, productId, question }, select: { id: true } });
  if (dupe) return NextResponse.json({ ok: true });

  // Only a first name is ever shown publicly.
  const askerName = (user.name ?? "").trim().split(/\s+/)[0]?.slice(0, 40) || "A customer";
  await db.productQuestion.create({ data: { productId, userId: user.id, askerName, question, status: "PENDING" } });
  return NextResponse.json({ ok: true });
}
