/**
 * Media library (pure rules; tested by src/lib/content/media.test.ts). Store pictures are uploaded once on
 * Admin → Catalogue → Media library, with a description (alt text), and reused anywhere a picture is
 * asked for: home and landing page sections, product photos and recipe covers. They are served from
 * /api/media/library/<file> only while the library still has them.
 */

export const LIBRARY_PREFIX = "/api/media/library/";
export const MEDIA_LIMITS = { titleMax: 80, altMax: 160, perUpload: 10, maxAssets: 2000, pageSize: 60 };
const FILE = /^[a-f0-9]{32}\.(?:jpg|png|webp)$/;

export const libraryUrl = (fileName: string) => `${LIBRARY_PREFIX}${fileName}`;
/** The library file name when `url` is a library picture (exactly), else null. */
export function libraryFile(url: string | null | undefined): string | null {
  if (!url?.startsWith(LIBRARY_PREFIX)) return null;
  const f = url.slice(LIBRARY_PREFIX.length);
  return FILE.test(f) ? f : null;
}
export const isLibraryUrl = (url: string | null | undefined) => libraryFile(url) !== null;

/** "IMG_2041 pongal-box_final.JPG" → "Pongal box final" (the original name is only a starting title). */
export function titleFromFileName(name: string): string {
  const base = name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/\b(img|dsc|pxl|image|photo)[_-]?\d+\b/gi, " ");
  const words = base.replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  const t = words ? words[0].toUpperCase() + words.slice(1) : "Picture";
  return t.slice(0, MEDIA_LIMITS.titleMax).trim();
}

export const cleanText = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Where a picture is used, for the library's "Used in" list and the delete check. */
export type MediaUse = { kind: "product" | "section" | "landing" | "article" | "popup"; label: string; href: string };

export function usageSummary(uses: MediaUse[]): string {
  if (!uses.length) return "Not used";
  const counts = new Map<string, number>();
  const name: Record<MediaUse["kind"], [string, string]> = {
    product: ["product", "products"], section: ["home page section", "home page sections"], landing: ["landing page section", "landing page sections"],
    article: ["recipe or article", "recipes and articles"], popup: ["welcome pop-up", "welcome pop-up"],
  };
  for (const u of uses) counts.set(u.kind, (counts.get(u.kind) ?? 0) + 1);
  return [...counts].map(([k, n]) => `${n} ${name[k as MediaUse["kind"]][n === 1 ? 0 : 1]}`).join(", ");
}

/** Width × height read from a JPG, PNG or WebP file's header (null if it can't be read). */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const u16be = (i: number) => (b[i] << 8) | b[i + 1];
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u24le = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const ok = (w: number, h: number) => (w > 0 && h > 0 ? { width: w, height: h } : null);
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50) {
    return ok(((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0, ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0);
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
      if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) return ok(u16be(i + 7), u16be(i + 5));
      i += 2 + u16be(i + 2);
    }
    return null;
  }
  if (b.length >= 30 && String.fromCharCode(b[8], b[9], b[10], b[11]) === "WEBP") {
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === "VP8X") return ok(u24le(24) + 1, u24le(27) + 1);
    if (chunk === "VP8 ") return ok(u16le(26) & 0x3fff, u16le(28) & 0x3fff);
    if (chunk === "VP8L") {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return ok((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
  }
  return null;
}
