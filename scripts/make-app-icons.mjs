// Builds the installable-app (PWA) icons from the Nutri Foodzee emblem.
// Usage: node scripts/make-app-icons.mjs   (writes public/icons/*.png)
// For sharper large icons, swap SRC for a bigger (≥ 512 px) emblem export and run again.
import sharp from "sharp";
import { mkdir } from "node:fs/promises";

const SRC = "public/brand/millets-club-emblem.png";
const OUT = "public/icons";
const CREAM = "#FFFAF0";
const GREEN = "#1B7A05";

await mkdir(OUT, { recursive: true });

/** Emblem centred on a square background, taking `scale` of the side. */
async function make(file, size, { scale, background, round = false }) {
  const inner = Math.round(size * scale);
  const emblem = await sharp(SRC).resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: "lanczos3" }).png().toBuffer();
  let base = sharp({ create: { width: size, height: size, channels: 4, background } });
  const layers = [];
  if (round) {
    // White disc behind the emblem (on the green maskable icon) so the artwork stays readable.
    const d = Math.round(size * 0.74);
    const disc = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${d / 2}" fill="${CREAM}"/></svg>`);
    layers.push({ input: disc });
  }
  layers.push({ input: emblem, gravity: "center" });
  await base.composite(layers).png({ compressionLevel: 9 }).toFile(`${OUT}/${file}`);
  console.log("wrote", `${OUT}/${file}`);
}

const clear = { r: 0, g: 0, b: 0, alpha: 0 };
await make("icon-192.png", 192, { scale: 0.92, background: clear });
await make("icon-512.png", 512, { scale: 0.92, background: clear });
// Maskable: launchers crop to circles/squircles, so keep the art inside the central 80% "safe zone".
await make("maskable-192.png", 192, { scale: 0.56, background: GREEN, round: true });
await make("maskable-512.png", 512, { scale: 0.56, background: GREEN, round: true });
// iOS home screen: no transparency allowed (it would turn black).
await make("apple-touch-icon.png", 180, { scale: 0.8, background: CREAM });
