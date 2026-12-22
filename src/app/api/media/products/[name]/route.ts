import { db } from "@/lib/core/db";
import { readImage, mimeFor, FILE_NAME_RE } from "@/lib/content/uploads";

/**
 * Serves product photos uploaded in Admin → Products. Only files a product actually points at
 * are served here, so this route can't be used to read review photos or staff avatars.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!FILE_NAME_RE.test(name)) return new Response("Not found", { status: 404 });
  const product = await db.product.findFirst({ where: { imageUrl: { endsWith: `/api/media/products/${name}` } }, select: { id: true } });
  const data = product ? await readImage(name) : null;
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
