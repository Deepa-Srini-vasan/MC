import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Admin dashboard pictures. All artwork comes from the client (millet-world style, see
 * docs/art-prompts/image-prompts.md); a picture whose file isn't in public/ yet simply doesn't show.
 */
export const ADMIN_ART = {
  banner: "/brand/admin/banner-valley.webp",
  greeting: "/brand/admin/greeting-bg.webp",
  reminder: "/brand/admin/admin-reminder.webp",
  cheer: "/brand/admin/admin-cheer-field.webp",
  sprout: "/brand/admin/admin-sprout.webp",
  sidebar: "/brand/admin/admin-sidebar-millet.webp",
} as const;

export function Art({ src, className = "" }: { src: string; className?: string }) {
  if (!existsSync(path.join(process.cwd(), "public", src))) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" aria-hidden className={className} />;
}
