import { db } from "@/lib/core/db";
import { readImage, mimeFor, FILE_NAME_RE } from "@/lib/content/uploads";

/**
 * Serves pictures uploaded in Admin → Build-a-box. Only files a box points at are served, so this
 * route can't be used to read other uploads (review photos, staff avatars…).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!FILE_NAME_RE.test(name)) return new Response("Not found", { status: 404 });
  const used = await db.bundle.findFirst({ where: { image: `/api/media/bundles/${name}` }, select: { id: true } });
  const data = used ? await readImage(name) : null;
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": mimeFor(name),
      // File names are random and never reused, so the content behind a URL never changes.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
