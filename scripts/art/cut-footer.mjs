// Makes the footer background from design/source-art/footer-source.webp (the purple footer with the grassy, golden
// wavy top), kept whole: the only change is that the black sky above the grass becomes see-through, so
// the page shows above the wave. Black pixels connected to the top edge turn transparent and the pixels
// next to them fade by brightness, so no dark fringe is left. Writes public/world/footer.webp.
// Run: node scripts/art/cut-footer.mjs
import sharp from "sharp";

const { data, info } = await sharp("design/source-art/footer-source.webp").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H } = info;
const lum = (p) => Math.max(data[p * 4], data[p * 4 + 1], data[p * 4 + 2]);
const bg = new Uint8Array(W * H);
const stack = [];
for (let x = 0; x < W; x++) stack.push(x);
for (let y = 0; y < H / 3; y++) stack.push(y * W, y * W + W - 1); // the sky reaches the sides near the top
while (stack.length) {
  const p = stack.pop();
  if (bg[p] || lum(p) > 22) continue;
  bg[p] = 1;
  const x = p % W, y = (p / W) | 0;
  if (y > H * 0.45) continue; // never flood into the lower half
  if (x > 0) stack.push(p - 1);
  if (x < W - 1) stack.push(p + 1);
  if (y > 0) stack.push(p - W);
  if (y < H - 1) stack.push(p + W);
}
for (let p = 0; p < W * H; p++) {
  const i = p * 4;
  if (bg[p]) { data[i + 3] = 0; continue; }
  const x = p % W, y = (p / W) | 0;
  let near = false;
  for (let dy = -2; dy <= 2 && !near; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < W && yy < H && bg[yy * W + xx]) { near = true; break; }
    }
  if (near) data[i + 3] = Math.round(255 * Math.min(1, Math.max(0, (lum(p) - 22) / 70)));
}
const o = await sharp(data, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 90, alphaQuality: 100 }).toFile("public/world/footer.webp");
console.log("public/world/footer.webp", o.width, "x", o.height, o.size, "bytes");
