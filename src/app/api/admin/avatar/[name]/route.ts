import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { readImage, mimeFor, FILE_NAME_RE } from "@/lib/content/uploads";

/** Staff profile photos: visible only to signed-in staff. */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!FILE_NAME_RE.test(name) || !(await requireStaff("account"))) return new Response("Not found", { status: 404 });
  const owner = await db.user.findFirst({ where: { avatarFile: name }, select: { id: true } });
  const data = owner ? await readImage(name) : null;
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": mimeFor(name), "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" },
  });
}
