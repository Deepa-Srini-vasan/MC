import crypto from "node:crypto";
import { storage } from "@/lib/core/storage";

/**
 * Image storage for uploads (review and return photos, product photos, staff avatars).
 * Development stores files on disk in UPLOAD_DIR (default ./uploads). In production set
 * STORAGE=s3 (plus S3_* settings) to keep them in a private S3 / R2 / Spaces bucket so they
 * survive redeploys; see src/lib/core/storage. Files are always served through /api/media routes.
 */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const FILE_NAME_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

const TYPES = [
  { ext: "jpg", mime: "image/jpeg", test: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: "png", mime: "image/png", test: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: "webp", mime: "image/webp", test: (b: Buffer) => b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP" },
];

export function mimeFor(fileName: string) {
  return TYPES.find((t) => fileName.endsWith("." + t.ext))?.mime ?? "application/octet-stream";
}

/** Longest side of a stored photo; bigger uploads are scaled down (never up). */
export const MAX_IMAGE_SIDE = 2400;

/**
 * Re-saves any accepted photo as WebP: turned upright from its camera orientation, scaled down to
 * MAX_IMAGE_SIDE, and without metadata (so a phone photo's GPS location is never kept).
 */
export async function toWebp(buf: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  return sharp(buf, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize(MAX_IMAGE_SIDE, MAX_IMAGE_SIDE, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer();
}

/** Checks the file's real content (not just its name), then stores it as WebP under a random name. */
export async function saveImage(file: File): Promise<{ fileName: string; mimeType: string; sizeBytes: number }> {
  if (file.size === 0) throw new Error("One of the photos is empty");
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Each photo must be under 5 MB");
  const buf = Buffer.from(await file.arrayBuffer());
  if (!TYPES.some((t) => t.test(buf))) throw new Error("Photos must be JPG, PNG or WebP images");
  let webp: Buffer;
  try {
    webp = await toWebp(buf);
  } catch {
    throw new Error("Photos must be JPG, PNG or WebP images");
  }
  const fileName = `${crypto.randomBytes(16).toString("hex")}.webp`;
  await storage().put(fileName, webp, "image/webp");
  return { fileName, mimeType: "image/webp", sizeBytes: webp.length };
}

export async function readImage(fileName: string) {
  if (!FILE_NAME_RE.test(fileName)) return null;
  return storage().get(fileName);
}

export async function deleteImage(fileName: string) {
  if (!FILE_NAME_RE.test(fileName)) return;
  await storage().remove(fileName);
}
