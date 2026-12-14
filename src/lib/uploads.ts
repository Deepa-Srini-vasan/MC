import crypto from "node:crypto";
import { storage } from "./storage";

/**
 * Image storage for uploads (review and return photos, product photos, staff avatars).
 * Development stores files on disk in UPLOAD_DIR (default ./uploads). In production set
 * STORAGE=s3 (plus S3_* settings) to keep them in a private S3 / R2 / Spaces bucket so they
 * survive redeploys; see src/lib/storage. Files are always served through /api/media routes.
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

/** Checks the file's real content (not just its name), then stores it under a random name. */
export async function saveImage(file: File): Promise<{ fileName: string; mimeType: string; sizeBytes: number }> {
  if (file.size === 0) throw new Error("One of the photos is empty");
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Each photo must be under 5 MB");
  const buf = Buffer.from(await file.arrayBuffer());
  const type = TYPES.find((t) => t.test(buf));
  if (!type) throw new Error("Photos must be JPG, PNG or WebP images");
  const fileName = `${crypto.randomBytes(16).toString("hex")}.${type.ext}`;
  await storage().put(fileName, buf, type.mime);
  return { fileName, mimeType: type.mime, sizeBytes: buf.length };
}

export async function readImage(fileName: string) {
  if (!FILE_NAME_RE.test(fileName)) return null;
  return storage().get(fileName);
}

export async function deleteImage(fileName: string) {
  if (!FILE_NAME_RE.test(fileName)) return;
  await storage().remove(fileName);
}
