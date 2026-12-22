import { readSession } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { readImage, mimeFor, FILE_NAME_RE } from "@/lib/content/uploads";

/** A customer's own profile photo: only that customer (signed in) can load it. */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const s = await readSession();
  if (!FILE_NAME_RE.test(name) || !s) return new Response("Not found", { status: 404 });
  const mine = await db.user.findFirst({ where: { id: s.uid, avatarFile: name }, select: { id: true } });
  const data = mine ? await readImage(name) : null;
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": mimeFor(name), "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" },
  });
}
