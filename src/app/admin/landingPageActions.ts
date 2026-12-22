"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { defaultConfig, fromIstInput } from "@/lib/content/homeSections";
import { LP_LIMITS, landingPath, slugProblem, slugify, uniqueSlug } from "@/lib/marketing/landingPageRules";

/** Landing pages (Admin → Content → Landing pages). Their blocks are HomeSection rows saved by homeActions.ts. */

type Result = { error?: string; ok?: boolean; message?: string; at?: number } | undefined;
class UserError extends Error {}

/** Same access as the home page builder. */
async function guard() {
  const u = await requireStaff("settings");
  if (!u) throw new UserError("You don't have access to this area");
  if (u.mustChangePassword) throw new UserError("Set your own password first");
  return u;
}

const str = (fd: FormData, k: string, max = 300) => String(fd.get(k) ?? "").trim().slice(0, max);
const done = (message?: string): Result => ({ ok: true, message, at: Date.now() });
const fail = (e: unknown): Result => {
  if (e instanceof UserError) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong. Please try again." };
};
const refresh = (id?: string, ...slugs: string[]) => {
  revalidatePath("/admin/landing-pages");
  if (id) revalidatePath(`/admin/landing-pages/${id}`);
  for (const s of slugs) revalidatePath(landingPath(s));
  revalidatePath("/sitemap.xml");
};

/** New page: a title, a web address made from it, and a starter banner + products, switched off. */
export async function createLandingPage(_: Result, fd: FormData): Promise<Result> {
  let id = "";
  try {
    const u = await guard();
    const title = str(fd, "title", LP_LIMITS.titleMax + 1);
    if (title.length < 3) return { error: "Give the page a name of at least 3 characters, e.g. Pongal millet sale." };
    if (title.length > LP_LIMITS.titleMax) return { error: `Keep the name under ${LP_LIMITS.titleMax} characters.` };
    if ((await db.landingPage.count()) >= LP_LIMITS.maxPages) return { error: `At most ${LP_LIMITS.maxPages} landing pages. Delete old ones first.` };
    const typed = str(fd, "slug", 80).toLowerCase();
    const base = typed || slugify(title) || "offer";
    const problem = slugProblem(base);
    if (problem) return { error: problem };
    const taken = (await db.landingPage.findMany({ select: { slug: true } })).map((p) => p.slug);
    if (typed && taken.includes(typed)) return { error: `${landingPath(typed)} is already used by another landing page.` };
    const slug = uniqueSlug(base, taken);
    const banner = { ...(defaultConfig("BANNER") as Record<string, unknown>), headline: title };
    const page = await db.landingPage.create({
      data: {
        slug, title, createdBy: u.phone, showTitle: false,
        sections: {
          create: [
            { type: "BANNER", title: "Top banner", config: JSON.stringify(banner), sortOrder: 10, isActive: true },
            { type: "PRODUCTS", title: "Products", config: JSON.stringify(defaultConfig("PRODUCTS")), sortOrder: 20, isActive: true },
          ],
        },
      },
    });
    id = page.id;
    await logActivity(u.phone, "content", "created a landing page", { target: title, targetId: id, detail: `${landingPath(slug)}, not published` });
    refresh();
  } catch (e) {
    return fail(e);
  }
  redirect(`/admin/landing-pages/${id}?created=1`);
}

/** Page settings: name, address, search text, publishing and schedule. */
export async function saveLandingPage(_: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const before = await db.landingPage.findUnique({ where: { id }, include: { _count: { select: { sections: { where: { isActive: true } } } } } });
    if (!before) return { error: "This landing page no longer exists." };
    const title = str(fd, "title", LP_LIMITS.titleMax + 1);
    if (title.length < 3 || title.length > LP_LIMITS.titleMax) return { error: `The name must be 3 to ${LP_LIMITS.titleMax} characters.` };
    const slug = str(fd, "slug", 80).toLowerCase();
    const problem = slugProblem(slug);
    if (problem) return { error: problem };
    if (slug !== before.slug && (await db.landingPage.findUnique({ where: { slug }, select: { id: true } }))) return { error: `${landingPath(slug)} is already used by another landing page.` };
    const metaTitle = str(fd, "metaTitle", LP_LIMITS.metaTitleMax + 1) || null;
    if (metaTitle && metaTitle.length > LP_LIMITS.metaTitleMax) return { error: `Keep the Google title under ${LP_LIMITS.metaTitleMax} characters.` };
    const metaDescription = str(fd, "metaDescription", LP_LIMITS.metaDescriptionMax + 1) || null;
    if (metaDescription && metaDescription.length > LP_LIMITS.metaDescriptionMax) return { error: `Keep the Google description under ${LP_LIMITS.metaDescriptionMax} characters.` };
    const startsAt = fromIstInput(str(fd, "startsAt"));
    const endsAt = fromIstInput(str(fd, "endsAt"));
    if ((startsAt && isNaN(+startsAt)) || (endsAt && isNaN(+endsAt))) return { error: "Check the schedule dates." };
    if (startsAt && endsAt && endsAt <= startsAt) return { error: "The end must be after the start." };
    const isActive = fd.get("isActive") === "on";
    if (isActive && !before._count.sections) return { error: "Turn on at least one section before publishing the page." };

    await db.landingPage.update({
      where: { id },
      data: { title, slug, metaTitle, metaDescription, startsAt, endsAt, isActive, showTitle: fd.get("showTitle") === "on", noIndex: fd.get("noIndex") === "on" },
    });
    const changes = [
      slug !== before.slug ? `address ${landingPath(before.slug)} → ${landingPath(slug)}` : "",
      isActive !== before.isActive ? (isActive ? "published" : "unpublished") : "",
    ].filter(Boolean).join(", ");
    await logActivity(u.phone, "content", "updated a landing page", { target: title, targetId: id, detail: changes || undefined });
    refresh(id, before.slug, slug);
    return done(slug !== before.slug ? `Saved. The page is now at ${landingPath(slug)}; links to the old address stop working.` : isActive ? "Saved." : "Saved. The page isn't published, so only staff can see it.");
  } catch (e) {
    return fail(e);
  }
}

/** Copy of a page with all its sections, unpublished. */
export async function duplicateLandingPage(_: Result, fd: FormData): Promise<Result> {
  let id = "";
  try {
    const u = await guard();
    const src = await db.landingPage.findUnique({ where: { id: str(fd, "id") }, include: { sections: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] } } });
    if (!src) return { error: "This landing page no longer exists." };
    if ((await db.landingPage.count()) >= LP_LIMITS.maxPages) return { error: `At most ${LP_LIMITS.maxPages} landing pages. Delete old ones first.` };
    const taken = (await db.landingPage.findMany({ select: { slug: true } })).map((p) => p.slug);
    const copy = await db.landingPage.create({
      data: {
        slug: uniqueSlug(`${src.slug}-copy`.slice(0, LP_LIMITS.slugMax).replace(/-+$/, ""), taken),
        title: `Copy of ${src.title}`.slice(0, LP_LIMITS.titleMax), showTitle: src.showTitle,
        metaTitle: src.metaTitle, metaDescription: src.metaDescription, noIndex: src.noIndex, createdBy: u.phone,
        sections: { create: src.sections.map((s, i) => ({ type: s.type, title: s.title, config: s.config, isActive: s.isActive, startsAt: s.startsAt, endsAt: s.endsAt, sortOrder: (i + 1) * 10 })) },
      },
    });
    id = copy.id;
    await logActivity(u.phone, "content", "duplicated a landing page", { target: copy.title, targetId: id, detail: `from ${src.title}` });
    refresh();
  } catch (e) {
    return fail(e);
  }
  redirect(`/admin/landing-pages/${id}`);
}

export async function deleteLandingPage(_: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const p = await db.landingPage.findUnique({ where: { id: str(fd, "id") }, include: { _count: { select: { sections: true } } } });
    if (!p) return { error: "Already deleted." };
    // Sections go with it (cascade). Uploaded banner pictures are left in place: other pages may reuse them.
    await db.landingPage.delete({ where: { id: p.id } });
    await logActivity(u.phone, "content", "deleted a landing page", { target: p.title, targetId: p.id, detail: `${landingPath(p.slug)}, ${p._count.sections} section(s)` });
    refresh(undefined, p.slug);
  } catch (e) {
    return fail(e);
  }
  redirect("/admin/landing-pages?deleted=1");
}
