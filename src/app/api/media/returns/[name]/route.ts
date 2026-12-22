import { db } from "@/lib/core/db";
import { currentUser, requireStaff } from "@/lib/auth/auth";
import { readImage, mimeFor, FILE_NAME_RE } from "@/lib/content/uploads";

/** Serves return photos. They are private: only the customer who sent them and staff with the orders area. */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!FILE_NAME_RE.test(name)) return new Response("Not found", { status: 404 });
  const photo = await db.returnPhoto.findUnique({ where: { fileName: name }, include: { request: { select: { userId: true } } } });
  if (!photo) return new Response("Not found", { status: 404 });
  const user = await currentUser();
  const allowed = !!user && (user.id === photo.request.userId || !!(await requireStaff("orders")));
  if (!allowed) return new Response("Not found", { status: 404 });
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
