import { db } from "@/lib/core/db";
import { viewerFor } from "@/lib/auth/auth";
import { readImage, mimeFor, FILE_NAME_RE } from "@/lib/content/uploads";

/** Serves review photos. Photos on reviews not yet approved are visible only to staff who handle reviews and the author. */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!FILE_NAME_RE.test(name)) return new Response("Not found", { status: 404 });
  const photo = await db.reviewPhoto.findUnique({ where: { fileName: name }, include: { review: true } });
  if (!photo) return new Response("Not found", { status: 404 });
  if (!photo.review.approved) {
    const s = await viewerFor("reviews");
    if (!s || (!s.staff && s.uid !== photo.review.userId)) return new Response("Not found", { status: 404 });
  }
  const data = await readImage(name);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": mimeFor(name),
      "Cache-Control": photo.review.approved ? "public, max-age=31536000, immutable" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
