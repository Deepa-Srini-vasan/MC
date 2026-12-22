import fs from "node:fs";
import path from "node:path";

/**
 * Optional full-section paintings for the scroll world. Drop files into public/world/ with these
 * names (png, webp or jpg) and the home page uses them automatically; until then each level uses
 * the drawn fallback (framed close-ups of the princess artwork, the drawn waterwheel, etc.).
 */
export const WORLD_SLOTS = ["S1-kingdom", "S2-castle-tower", "S3-millet-mill", "S4-castle-kitchen", "S5-royal-pantry", "S6-cave-sunset"] as const;
export type WorldSlot = (typeof WORLD_SLOTS)[number];

export function worldArt(): Partial<Record<WorldSlot, string>> {
  const dir = path.join(process.cwd(), "public", "world");
  const out: Partial<Record<WorldSlot, string>> = {};
  let files: string[] = [];
  try { files = fs.readdirSync(dir); } catch { return out; }
  for (const slot of WORLD_SLOTS) {
    const f = files.find((x) => x.toLowerCase().startsWith(slot.toLowerCase() + ".") && /\.(png|webp|jpe?g)$/i.test(x));
    if (f) out[slot] = `/world/${f}`;
  }
  return out;
}
