// Cuts the sky (and sun) out of the farmland picture so it can sit over the hero painting.
// Usage: node scripts/art/cut-hero-front.mjs design/source-art/hero-front-source.webp
// Sky pixels are pale with lots of blue; hills are green with little blue. Only sky that
// connects to the top edge is removed, so light spots inside the hills stay.
import sharp from "sharp";

const src = process.argv[2] ?? "design/source-art/hero-front-source.webp";
const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: w, height: h } = info;
const blue = (i) => data[i * 3 + 2];
const SKY = 165; // blue at or above this counts as sky
const SOFT = 145; // between SOFT and SKY the edge fades

// Flood fill from the top row through sky-coloured pixels.
const sky = new Uint8Array(w * h);
const stack = [];
for (let x = 0; x < w; x++) if (blue(x) >= SKY) { sky[x] = 1; stack.push(x); }
while (stack.length) {
  const i = stack.pop(), x = i % w, y = (i / w) | 0;
  for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
    const j = ny * w + nx;
    if (!sky[j] && blue(j) >= SKY) { sky[j] = 1; stack.push(j); }
  }
}

// Alpha: sky is clear; pixels touching the sky fade by how sky-like they are.
const rgba = Buffer.alloc(w * h * 4);
for (let i = 0; i < w * h; i++) {
  rgba[i * 4] = data[i * 3]; rgba[i * 4 + 1] = data[i * 3 + 1]; rgba[i * 4 + 2] = data[i * 3 + 2];
  let a = 255;
  if (sky[i]) a = 0;
  else {
    const x = i % w, y = (i / w) | 0;
    const nearSky = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
      const nx = x + dx, ny = y + dy;
      return nx >= 0 && ny >= 0 && nx < w && ny < h && sky[ny * w + nx];
    });
    if (nearSky) a = Math.round(255 * Math.min(1, Math.max(0, (SKY - blue(i)) / (SKY - SOFT))));
  }
  rgba[i * 4 + 3] = a;
}

await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
  .resize(1920, 1080, { fit: "cover", position: "bottom", kernel: "lanczos3" })
  .webp({ lossless: true })
  .toFile("public/world/hero-front.webp");
console.log(`cut ${w}×${h} → public/world/hero-front.webp 1920×1080`);
