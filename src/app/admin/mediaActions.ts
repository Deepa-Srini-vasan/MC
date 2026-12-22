"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { saveImage, deleteImage, readImage } from "@/lib/content/uploads";
import { MEDIA_LIMITS, cleanText, imageSize, titleFromFileName, usageSummary } from "@/lib/content/mediaRules";
import { usesOf } from "@/lib/content/media";

/** Media library (Admin → Catalogue → Media library). Products access (admins and managers). */

type Result = { error?: string; ok?: boolean; message?: string; at?: number } | undefined;
class UserError extends Error {}

async function guard() {
  const u = await requireStaff("products");
  if (!u) throw new UserError("You don't have access to the media library");
  if (u.mustChangePassword) throw new UserError("Set your own password first");
  return u;
}
const done = (message?: string): Result => ({ ok: true, message, at: Date.now() });
const fail = (e: unknown): Result => {
  if (e instanceof UserError) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong. Please try again." };
};

/** Up to 10 pictures at once; one description (alt text) can be given for all of them. */
export async function uploadMedia(_: Result, fd: FormData): Promise<Result> {
  const saved: string[] = [];
  try {
    const u = await guard();
    const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return { error: "Choose one or more pictures (JPG, PNG or WebP, up to 5 MB each)." };
    if (files.length > MEDIA_LIMITS.perUpload) return { error: `Upload at most ${MEDIA_LIMITS.perUpload} pictures at a time.` };
    if ((await db.mediaAsset.count()) + files.length > MEDIA_LIMITS.maxAssets) return { error: `The library holds at most ${MEDIA_LIMITS.maxAssets} pictures. Delete unused ones first.` };
    const alt = cleanText(fd.get("alt"), MEDIA_LIMITS.altMax);
    // Check every file before saving any, so a bad one doesn't leave half an upload.
    const rows = [];
    for (const file of files) {
      let s;
      try {
        s = await saveImage(file);
      } catch (e) {
        const msg = e instanceof Error ? e.message.replace(/^Photos must be JPG, PNG or WebP images/, "isn’t a JPG, PNG or WebP picture").replace(/^Each photo must be/, "must be").replace(/^One of the photos is empty/, "is empty") : "couldn't be uploaded";
        throw new UserError(`${file.name} ${msg}.`.replace(/\.\.$/, "."));
      }
      saved.push(s.fileName);
      const buf = await readImage(s.fileName);
      const size = buf ? imageSize(buf) : null;
      rows.push({ fileName: s.fileName, title: titleFromFileName(file.name), alt, mimeType: s.mimeType, sizeBytes: s.sizeBytes, width: size?.width ?? null, height: size?.height ?? null, uploadedBy: u.phone });
    }
    await db.mediaAsset.createMany({ data: rows });
    saved.length = 0; // stored for good
    await logActivity(u.phone, "content", "uploaded to the media library", { target: rows.map((r) => r.title).join(", ").slice(0, 200), detail: `${rows.length} picture(s)` });
    revalidatePath("/admin/media");
    return done(rows.length === 1 ? `Added “${rows[0].title}”.` : `Added ${rows.length} pictures.`);
  } catch (e) {
    for (const f of saved) await deleteImage(f).catch(() => {});
    return fail(e);
  }
}

export async function saveMedia(_: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = String(fd.get("id") ?? "");
    const title = cleanText(fd.get("title"), MEDIA_LIMITS.titleMax + 1);
    const alt = cleanText(fd.get("alt"), MEDIA_LIMITS.altMax + 1);
    if (title.length < 2 || title.length > MEDIA_LIMITS.titleMax) return { error: `The name must be 2 to ${MEDIA_LIMITS.titleMax} characters.` };
    if (alt.length > MEDIA_LIMITS.altMax) return { error: `Keep the description under ${MEDIA_LIMITS.altMax} characters.` };
    const a = await db.mediaAsset.update({ where: { id }, data: { title, alt } }).catch(() => null);
    if (!a) return { error: "This picture is no longer in the library." };
    await logActivity(u.phone, "content", "updated a media library picture", { target: title, targetId: id });
    revalidatePath("/admin/media");
    return done("Saved.");
  } catch (e) {
    return fail(e);
  }
}

/** Deletes a picture that nothing uses any more (a used one would turn into a broken image). */
export async function deleteMedia(_: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const a = await db.mediaAsset.findUnique({ where: { id: String(fd.get("id") ?? "") } });
    if (!a) return { error: "Already deleted." };
    const uses = (await usesOf([a.fileName])).get(a.fileName) ?? [];
    if (uses.length) return { error: `Still used in ${usageSummary(uses)}. Change those to another picture first.` };
    await db.mediaAsset.delete({ where: { id: a.id } });
    await deleteImage(a.fileName).catch(() => {});
    await logActivity(u.phone, "content", "deleted a media library picture", { target: a.title, targetId: a.id });
    revalidatePath("/admin/media");
    return done(`Deleted “${a.title}”.`);
  } catch (e) {
    return fail(e);
  }
}
