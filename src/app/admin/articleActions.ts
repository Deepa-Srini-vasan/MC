"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { saveImage, deleteImage } from "@/lib/content/uploads";
import { isLibraryUrl, libraryFile } from "@/lib/content/mediaRules";
import { COVER_PATH, KINDS, coverFile, lines, normTag, slugify } from "@/lib/content/articles";

/** Result shape shown inline by ActionForm / the article form. */
type Result = { error?: string; ok?: boolean; message?: string; at?: number } | undefined;

class UserError extends Error {}

async function guard() {
  const u = await requireStaff("products");
  if (!u) throw new UserError("You don't have access to this area");
  if (u.mustChangePassword) throw new UserError("Set your own password first");
  return u;
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const done = (message?: string): Result => ({ ok: true, message, at: Date.now() });
const fail = (e: unknown): Result => {
  if (e instanceof UserError) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong. Please try again." };
};

function intOrNull(v: string, label: string, min: number, max: number) {
  if (!v) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new UserError(`${label} must be a whole number from ${min} to ${max}`);
  return n;
}

function revalidateAll(slugs: (string | undefined)[]) {
  revalidatePath("/admin/articles");
  revalidatePath("/recipes");
  for (const s of slugs) if (s) revalidatePath(`/recipes/${s}`);
  revalidatePath("/p/[slug]", "page");
  revalidatePath("/sitemap.xml");
  revalidatePath("/");
}

/** Removes an uploaded cover file once no article points at it any more. */
async function releaseCover(cover: string | null | undefined) {
  const file = coverFile(cover);
  if (!file) return;
  const still = await db.article.count({ where: { coverImage: `${COVER_PATH}${file}` } });
  if (!still) await deleteImage(file).catch(() => {});
}

/** Create or update an article. The clicked button's `intent` decides: save | publish | unpublish. */
export async function saveArticle(_prev: Result, fd: FormData): Promise<Result> {
  let createdId: string | null = null;
  try {
    const u = await guard();
    const id = str(fd, "id");
    const before = id ? await db.article.findUnique({ where: { id } }) : null;
    if (id && !before) return { error: "This article no longer exists" };
    const intent = str(fd, "intent") || "save";

    const kind = str(fd, "kind");
    if (!(KINDS as readonly string[]).includes(kind)) throw new UserError("Choose Recipe or Article");
    const title = str(fd, "title").replace(/\s+/g, " ");
    if (title.length < 3 || title.length > 120) throw new UserError("Title must be 3 to 120 characters");
    const slug = slugify(str(fd, "slug") || title);
    if (slug.length < 2) throw new UserError("Choose a web address (slug) with letters or numbers");
    const clash = await db.article.findFirst({ where: { slug, ...(id ? { id: { not: id } } : {}) }, select: { title: true } });
    if (clash) throw new UserError(`The web address “${slug}” is already used by “${clash.title}”. Pick another.`);

    const excerpt = str(fd, "excerpt");
    if (excerpt.length > 300) throw new UserError("Short summary must be under 300 characters");
    const body = String(fd.get("body") ?? "").replace(/\r\n?/g, "\n").trim();
    if (body.length > 50_000) throw new UserError("The article text is too long (50,000 characters max)");
    const author = str(fd, "author").slice(0, 80);
    const seoTitle = str(fd, "seoTitle");
    const seoDesc = str(fd, "seoDesc");
    if (seoTitle.length > 70) throw new UserError("Search title must be 70 characters or fewer");
    if (seoDesc.length > 170) throw new UserError("Search description must be 170 characters or fewer");

    const tags = [...new Set(str(fd, "tags").split(",").map(normTag).filter(Boolean))];
    if (tags.length > 10) throw new UserError("Use up to 10 tags");
    const wanted = [...new Set(fd.getAll("productIds").map(String).filter(Boolean))].slice(0, 12);
    const found = wanted.length ? await db.product.findMany({ where: { id: { in: wanted } }, select: { id: true } }) : [];
    const productIds = wanted.filter((p) => found.some((f) => f.id === p));

    const isRecipe = kind === "RECIPE";
    const prepMinutes = isRecipe ? intOrNull(str(fd, "prepMinutes"), "Prep time", 0, 1440) : null;
    const cookMinutes = isRecipe ? intOrNull(str(fd, "cookMinutes"), "Cook time", 0, 1440) : null;
    const serves = isRecipe ? intOrNull(str(fd, "serves"), "Serves", 1, 100) : null;
    const ingredients = isRecipe ? lines(String(fd.get("ingredients") ?? "")).map((l) => l.slice(0, 200)).join("\n") || null : null;
    const steps = isRecipe ? lines(String(fd.get("steps") ?? "")).map((l) => l.slice(0, 1000)).join("\n") || null : null;
    if (isRecipe && ingredients && ingredients.split("\n").length > 60) throw new UserError("Up to 60 ingredients");
    if (isRecipe && steps && steps.split("\n").length > 40) throw new UserError("Up to 40 steps");

    // Cover: a new upload wins, then a pasted https link, then "remove".
    let coverImage = before?.coverImage ?? null;
    const file = fd.get("coverFile");
    const coverUrl = str(fd, "coverUrl");
    let uploaded: string | null = null;
    if (file instanceof File && file.size > 0) {
      try {
        uploaded = (await saveImage(file)).fileName;
      } catch (e) {
        const m = e instanceof Error ? e.message : "";
        throw new UserError(/5 MB/.test(m) ? "The cover image must be under 5 MB" : /JPG/.test(m) ? "The cover image must be a JPG, PNG or WebP picture" : "The cover image couldn’t be uploaded");
      }
      coverImage = `${COVER_PATH}${uploaded}`;
    } else if (str(fd, "removeCover") === "1") {
      coverImage = null;
    } else if (coverUrl && coverUrl !== before?.coverImage) {
      let ok = isLibraryUrl(coverUrl) && !!(await db.mediaAsset.findUnique({ where: { fileName: libraryFile(coverUrl)! }, select: { id: true } }));
      if (!ok) {
        try {
          const parsed = new URL(coverUrl);
          ok = parsed.protocol === "https:" && coverUrl.length <= 500;
        } catch {}
      }
      if (!ok) throw new UserError("Cover link must start with https:// or be a media library picture (or upload a photo instead)");
      coverImage = coverUrl;
    } else if (!coverUrl && before?.coverImage && !coverFile(before.coverImage)) {
      coverImage = null; // a pasted link was cleared
    }

    let status = before?.status ?? "DRAFT";
    let publishedAt = before?.publishedAt ?? null;
    if (intent === "publish") {
      if (!body && !(isRecipe && steps)) throw new UserError(isRecipe ? "Add the method steps or some text before publishing" : "Write the article before publishing");
      status = "PUBLISHED";
      publishedAt = publishedAt ?? new Date();
    } else if (intent === "unpublish") status = "DRAFT";

    const data = {
      kind, title, slug, excerpt: excerpt || null, body, coverImage, tags: tags.join(","), productIds: productIds.join(","),
      prepMinutes, cookMinutes, serves, ingredients, steps, status, publishedAt,
      author: author || null, seoTitle: seoTitle || null, seoDesc: seoDesc || null,
    };

    let savedId: string;
    try {
      if (before) savedId = (await db.article.update({ where: { id: before.id }, data })).id;
      else savedId = createdId = (await db.article.create({ data })).id;
    } catch (e) {
      if (uploaded) await deleteImage(uploaded).catch(() => {});
      throw e;
    }
    if (before && before.coverImage !== coverImage) await releaseCover(before.coverImage);

    const what = intent === "publish" ? (before?.status === "PUBLISHED" ? "updated published article" : "published article") : intent === "unpublish" ? "unpublished article" : before ? "edited article" : "created article";
    await logActivity(u.phone, "products", what, { target: title, targetId: savedId, detail: `${kind.toLowerCase()} /recipes/${slug}` });
    revalidateAll([before?.slug, slug]);
    if (!createdId) return done(intent === "publish" ? (before?.status === "PUBLISHED" ? "Saved. The changes are live." : "Published. It’s live on the store.") : intent === "unpublish" ? "Unpublished. Customers can’t see it now." : "Saved.");
  } catch (e) {
    return fail(e);
  }
  redirect(`/admin/articles/${createdId}?created=1`);
}

/** Quick publish / unpublish from the list. */
export async function setArticleStatus(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const a = await db.article.findUnique({ where: { id: str(fd, "id") } });
    if (!a) return { error: "This article no longer exists" };
    const publish = str(fd, "status") === "PUBLISHED";
    if (publish && !a.body.trim() && !(a.kind === "RECIPE" && a.steps?.trim())) return { error: "Add some content before publishing" };
    await db.article.update({ where: { id: a.id }, data: publish ? { status: "PUBLISHED", publishedAt: a.publishedAt ?? new Date() } : { status: "DRAFT" } });
    await logActivity(u.phone, "products", publish ? "published article" : "unpublished article", { target: a.title, targetId: a.id });
    revalidateAll([a.slug]);
    return done(publish ? "Published." : "Unpublished.");
  } catch (e) {
    return fail(e);
  }
}

export async function deleteArticle(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const a = await db.article.findUnique({ where: { id: str(fd, "id") } });
    if (!a) return { error: "This article no longer exists" };
    await db.article.delete({ where: { id: a.id } });
    await releaseCover(a.coverImage);
    await logActivity(u.phone, "products", "deleted article", { target: a.title, targetId: a.id, detail: `/recipes/${a.slug}` });
    revalidateAll([a.slug]);
  } catch (e) {
    return fail(e);
  }
  redirect("/admin/articles?deleted=1");
}
