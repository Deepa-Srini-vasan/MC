import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { readImage, mimeFor, FILE_NAME_RE } from "@/lib/content/uploads";

/** Proof-of-delivery photos taken by riders. Private: staff with the orders area only (not customers, not riders). */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!FILE_NAME_RE.test(name)) return new Response("Not found", { status: 404 });
  if (!(await requireStaff("orders"))) return new Response("Not found", { status: 404 });
  const proof = await db.deliveryAttempt.findUnique({ where: { photoFile: name }, select: { id: true } });
  if (!proof) return new Response("Not found", { status: 404 });
  const data = await readImage(name);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": mimeFor(name),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
