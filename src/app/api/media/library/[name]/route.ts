import { db } from "@/lib/core/db";
import { readImage, mimeFor, FILE_NAME_RE } from "@/lib/content/uploads";

/**
 * Serves Media library pictures (Admin → Content → Media library). Only files the library has a row for
 * are served, so this route can't be used to read other uploads (review photos, staff avatars…).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!FILE_NAME_RE.test(name)) return new Response("Not found", { status: 404 });
  const asset = await db.mediaAsset.findUnique({ where: { fileName: name }, select: { id: true } });
  const data = asset ? await readImage(name) : null;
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
