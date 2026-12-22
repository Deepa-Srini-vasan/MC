// Builds the installable-app (PWA) icons and the browser tab icons from the Nutri Foodzee logo.
// Usage: node scripts/art/make-app-icons.mjs
//   writes public/icons/*.png (app icons), src/app/icon.png and public/favicon.ico (tab icons)
// The logo file is only 150×58 px, so the 512 px icons are a little soft. For sharp icons, put a
// bigger logo export (1000 px wide or more, transparent PNG or WebP) at design/source-art/nutri-foodzee-logo-large.*
// and run this again: it uses that file when it is there.
// App icons and tab icons stay PNG / ICO: iPhones need PNG home-screen icons and browsers need ICO / PNG tab icons.
import sharp from "sharp";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";

const LARGE = ["png", "webp"].map((e) => `design/source-art/nutri-foodzee-logo-large.${e}`).find((f) => existsSync(f));
const SRC = LARGE ?? "public/brand/nutri-foodzee-logo.png";
const OUT = "public/icons";
const CREAM = "#FFFAF0";
const clear = { r: 0, g: 0, b: 0, alpha: 0 };

await mkdir(OUT, { recursive: true });
console.log("logo:", SRC);

/** Art centred on a square background, at most `scale` of the side in each direction. */
async function square(art, size, scale, background) {
  const inner = Math.round(size * scale);
  const fitted = await sharp(art).resize(inner, inner, { fit: "inside", kernel: "lanczos3" }).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: fitted, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

const logo = await sharp(SRC).trim().png().toBuffer();

// App icons: the whole logo on cream. A solid background keeps the wide logo readable on any
// launcher, and iOS turns transparency black.
for (const [file, size, scale] of [
  ["icon-192.png", 192, 0.86],
  ["icon-512.png", 512, 0.86],
  // Maskable: launchers crop to circles / squircles, so keep the logo inside the central safe zone.
  ["maskable-192.png", 192, 0.7],
  ["maskable-512.png", 512, 0.7],
  ["apple-touch-icon.png", 180, 0.84],
]) {
  await writeFile(`${OUT}/${file}`, await square(logo, size, scale, CREAM));
  console.log("wrote", `${OUT}/${file}`);
}

// Tab icons: only the dancing figure (the left part of the logo). The words can't be read at 16-48 px.
const { data, info } = await sharp(logo).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const isFigure = (x, y) => {
  const i = (y * info.width + x) * 4;
  const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
  return a > 40 && r > 180 && g < 170 && b < 120; // the orange figure (the words are yellow and blue)
};
let left = info.width, right = 0, top = info.height, bottom = 0;
for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) if (isFigure(x, y)) {
  left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
}
const figure = await sharp(logo).extract({ left, top, width: right - left + 1, height: bottom - top + 1 }).png().toBuffer();
await writeFile("src/app/icon.png", await square(figure, 64, 0.94, clear));
console.log("wrote src/app/icon.png");

// favicon.ico with 16, 32 and 48 px PNG images inside (the ICO format allows PNG entries).
const sizes = [16, 32, 48];
const pngs = await Promise.all(sizes.map((s) => square(figure, s, 0.96, clear)));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  header.writeUInt8(s, e); header.writeUInt8(s, e + 1); header.writeUInt8(0, e + 2); header.writeUInt8(0, e + 3);
  header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(pngs[i].length, e + 8); header.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
await writeFile("public/favicon.ico", Buffer.concat([header, ...pngs]));
console.log("wrote public/favicon.ico");
