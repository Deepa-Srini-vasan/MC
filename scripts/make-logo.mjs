// Builds trimmed web versions of the Nutri Foodzee logo from the original PNG.
// Usage: node scripts/make-logo.mjs <path-to-original.png>
import sharp from "sharp";

const src = process.argv[2];
// Work on raw RGBA pixels over white so we can measure the artwork ourselves.
const { data, info } = await sharp(src).flatten({ background: "#ffffff" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H } = info;
const ink = (x, y) => { const i = (y * W + x) * 4; return Math.min(data[i], data[i + 1], data[i + 2]) < 200; };

function bbox(y0, y1) {
  let minX = W, minY = H, maxX = -1, maxY = -1;
  for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) if (ink(x, y)) {
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

// Rows with no artwork separate the emblem from the wordmark.
const rowHasInk = Array.from({ length: H }, (_, y) => { for (let x = 0; x < W; x++) if (ink(x, y)) return true; return false; });
const all = bbox(0, H);
// Find the first empty gap of 40+ rows after the emblem starts (the TM mark sits beside the emblem).
let gapStart = -1;
for (let y = all.top, run = 0; y < all.top + all.height; y++) {
  run = rowHasInk[y] ? 0 : run + 1;
  if (run === 40) { gapStart = y - 39; break; }
}
console.log("artwork", all, "gap at", gapStart);

const toAlpha = (buf, w, h) => {
  const out = Buffer.from(buf);
  for (let i = 0; i < out.length; i += 4) {
    const m = Math.min(out[i], out[i + 1], out[i + 2]);
    out[i + 3] = m > 240 ? 0 : m > 200 ? Math.round((255 * (240 - m)) / 40) : 255;
  }
  return sharp(out, { raw: { width: w, height: h, channels: 4 } });
};
const crop = async (box, pad) => {
  const b = { left: Math.max(0, box.left - pad), top: Math.max(0, box.top - pad) };
  b.width = Math.min(W - b.left, box.width + pad * 2); b.height = Math.min(H - b.top, box.height + pad * 2);
  const r = await sharp(data, { raw: info }).extract(b).raw().toBuffer({ resolveWithObject: true });
  return toAlpha(r.data, r.info.width, r.info.height);
};

await (await crop(all, 12)).resize({ width: 480 }).png({ compressionLevel: 9 }).toFile("public/brand/millets-club-logo.png");
// Emblem: the tree circle only, without the TM mark on its right.
const top = bbox(all.top, gapStart);
// Drop the small TM: keep the widest connected block by limiting to the circle's horizontal span.
const centerX = Math.round(W / 2);
let l = centerX, r = centerX;
for (let x = centerX; x >= 0; x--) { let hit = false; for (let y = top.top; y < top.top + top.height; y++) if (ink(x, y)) { hit = true; break; } if (hit) l = x; else if (centerX - x > 40 && l - x > 30) break; }
for (let x = centerX; x < W; x++) { let hit = false; for (let y = top.top; y < top.top + top.height; y++) if (ink(x, y)) { hit = true; break; } if (hit) r = x; else if (x - r > 30) break; }
const emblemBox = { left: l, top: top.top, width: r - l + 1, height: top.height };
console.log("emblem", emblemBox);
const em = await crop(emblemBox, 8);
await em.clone().resize({ width: 256 }).png({ compressionLevel: 9 }).toFile("public/brand/millets-club-emblem.png");
await em.clone().resize(64, 64, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile("src/app/icon.png");
console.log("done");
