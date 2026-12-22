/**
 * Media library rules (src/lib/content/mediaRules.ts). Run: npx tsx --test src/lib/content/media.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatBytes, libraryFile, libraryUrl, titleFromFileName, usageSummary } from "@/lib/content/mediaRules";

const F = "0123456789abcdef0123456789abcdef.webp";

test("library URLs round-trip; anything else is not a library picture", () => {
  assert.equal(libraryFile(libraryUrl(F)), F);
  assert.equal(libraryFile(`/api/media/banners/${F}`), null);
  assert.equal(libraryFile(`/api/media/library/../${F}`), null);
  assert.equal(libraryFile(`/api/media/library/${F}?x=1`), null);
  assert.equal(libraryFile(null), null);
});

test("titles from camera-style file names", () => {
  assert.equal(titleFromFileName("IMG_2041 pongal-box_final.JPG"), "Pongal box final");
  assert.equal(titleFromFileName("ragi.png"), "Ragi");
  assert.equal(titleFromFileName("IMG_0001.jpg"), "Picture");
});

test("sizes and usage summaries", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(3.5 * 1024 * 1024), "3.5 MB");
  assert.equal(usageSummary([]), "Not used");
  assert.equal(usageSummary([
    { kind: "product", label: "a", href: "" }, { kind: "product", label: "b", href: "" }, { kind: "landing", label: "c", href: "" },
  ]), "2 products, 1 landing page section");
});

test("image sizes from real headers", async () => {
  const { imageSize } = await import("@/lib/content/mediaRules");
  const fs = await import("node:fs");
  const path = await import("node:path");
  // Real files shipped in /public: whatever they are, the size must be read and sensible.
  const dir = path.join(process.cwd(), "public");
  const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).slice(0, 12);
  assert.ok(files.length > 0);
  for (const f of files) {
    const s = imageSize(fs.readFileSync(path.join(dir, f)));
    assert.ok(s && s.width > 0 && s.width < 20000 && s.height > 0 && s.height < 20000, `${f}: ${JSON.stringify(s)}`);
  }
  // Hand-made PNG header: 300 × 200.
  const png = new Uint8Array(24); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); png.set([0, 0, 1, 44, 0, 0, 0, 200], 16);
  assert.deepEqual(imageSize(png), { width: 300, height: 200 });
  assert.equal(imageSize(new Uint8Array([1, 2, 3])), null);
});
