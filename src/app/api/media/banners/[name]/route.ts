import { db } from "@/lib/core/db";
import { readImage, mimeFor, FILE_NAME_RE } from "@/lib/content/uploads";

/**
 * Serves pictures uploaded in Admin → Home page builder (banners, text sections) and the
 * welcome pop-up. Only files a home section or the pop-up setting points at are served, so this
 * route can't be used to read other uploads (review photos, staff avatars…).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!FILE_NAME_RE.test(name)) return new Response("Not found", { status: 404 });
  const url = `/api/media/banners/${name}`;
  const [section, setting] = await Promise.all([
    db.homeSection.findFirst({ where: { config: { contains: url } }, select: { id: true } }),
    db.setting.findFirst({ where: { key: "content.popup.image", value: url }, select: { key: true } }),
  ]);
  const data = section || setting ? await readImage(name) : null;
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
