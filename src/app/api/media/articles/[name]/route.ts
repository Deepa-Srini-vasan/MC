import { db } from "@/lib/core/db";
import { readSession, isStaff } from "@/lib/auth/auth";
import { readImage, mimeFor, FILE_NAME_RE } from "@/lib/content/uploads";
import { COVER_PATH, publishedWhere } from "@/lib/content/articles";

/**
 * Serves recipe / blog cover photos uploaded in Admin → Recipes & blog. Only files that an
 * article actually points at are served: to everyone when that article is published, otherwise
 * only to signed-in staff (drafts). Review photos and avatars can't be read through here.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!FILE_NAME_RE.test(name)) return notFound();
  const where = { coverImage: `${COVER_PATH}${name}` };
  const published = await db.article.findFirst({ where: { ...where, ...publishedWhere() }, select: { id: true } });
  if (!published) {
    const draft = await db.article.findFirst({ where, select: { id: true } });
    const s = draft ? await readSession() : null;
    if (!s || !isStaff(s.role)) return notFound();
  }
  const data = await readImage(name);
  if (!data) return notFound();
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": mimeFor(name),
      // Random, never-reused names; drafts stay private (a draft cover must not sit in shared caches).
      "Cache-Control": published ? "public, max-age=31536000, immutable" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
