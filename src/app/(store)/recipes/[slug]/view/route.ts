import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { readSession, isStaff } from "@/lib/auth/auth";
import { hit, clientIp } from "@/lib/core/rateLimit";
import { BOT_UA, publishedWhere } from "@/lib/content/articles";

/**
 * Counts one view of a published recipe/article. The page calls this a few seconds after it
 * opens (once per browser tab session). Bots, staff and repeat hits from the same address
 * within 30 minutes are not counted. Always answers 204 so it reveals nothing.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const none = new NextResponse(null, { status: 204 });
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) return none;
  if (BOT_UA.test(req.headers.get("user-agent") ?? "")) return none;
  const s = await readSession();
  if (s && isStaff(s.role)) return none;
  const ip = clientIp(req.headers);
  if (hit(`article-views:${ip}`, 60, 10 * 60_000) || hit(`article-view:${ip}:${slug}`, 1, 30 * 60_000)) return none;
  await db.article.updateMany({ where: { slug, ...publishedWhere() }, data: { views: { increment: 1 } } }).catch(() => {});
  return none;
}
