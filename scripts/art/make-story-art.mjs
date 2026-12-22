// Builds web images for the storefront story from the original Millet Princess artwork.
// Usage: node scripts/art/make-story-art.mjs <path-to-original>
import sharp from "sharp";

const src = process.argv[2];
const out = (name) => `public/story/${name}`;
// Full scene for the hero (two sizes so phones download less).
await sharp(src).webp({ quality: 84 }).toFile(out("kingdom.webp"));
await sharp(src).resize({ width: 820 }).webp({ quality: 80 }).toFile(out("kingdom-820.webp"));
// Close-ups used as chapter illustrations (coordinates in the 1376×768 original).
const crops = {
  "princess.webp": { left: 40, top: 150, width: 460, height: 470 },
  "fields.webp": { left: 440, top: 400, width: 560, height: 368 },
  "village.webp": { left: 700, top: 110, width: 560, height: 450 },
  "friends.webp": { left: 40, top: 300, width: 240, height: 170 },
  "lanterns.webp": { left: 1000, top: 0, width: 376, height: 300 },
};
for (const [name, box] of Object.entries(crops)) {
  await sharp(src).extract(box).resize({ width: Math.min(900, box.width * 2) }).webp({ quality: 84 }).toFile(out(name));
}
console.log("done");
