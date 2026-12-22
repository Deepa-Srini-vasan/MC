import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Store-wide pictures that replace small drawings (client artwork, see docs/art-prompts/image-prompts.md).
 * The root layout lists the ones whose file is present in <html data-art="...">; CSS in globals.css
 * then shows the picture and hides the old drawing. Missing files are never requested.
 */
export const SITE_ART = {
  eyebrow: "/brand/icons/deco-eyebrow-leaf.webp",
  underline: "/brand/deco-underline.webp",
  eye: "/brand/icons/ui-eye.webp",
  chat: "/brand/icons/ui-chat.webp",
  hills: "/brand/deco-hills.webp",
} as const;

export function presentArt(): string {
  return Object.entries(SITE_ART)
    .filter(([, src]) => existsSync(path.join(process.cwd(), "public", src)))
    .map(([k]) => k)
    .join(" ");
}
