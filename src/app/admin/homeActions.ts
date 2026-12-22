"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { saveImage, deleteImage } from "@/lib/content/uploads";
import {
  SECTION_INFO, defaultConfig, fromIstInput, isSectionType, parseConfig, parseSection, type SectionType,
} from "@/lib/content/homeSections";
import { POPUP_DEFAULTS, popupKey, type WelcomePopupSettings } from "@/lib/content/storeContent";
import { couponIsLive } from "@/lib/marketing/welcomePopup";
import { LP_LIMITS, landingPath } from "@/lib/marketing/landingPageRules";

/** Home page builder and welcome pop-up (Admin → Home page builder, Admin → Store info & banner). */

type Result = { error?: string; ok?: boolean; message?: string; at?: number; imageUrl?: string } | undefined;
class UserError extends Error {}

async function guard() {
  const u = await requireStaff("settings");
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

/**
 * Sections belong to the home page (pageId null) or to a landing page (Admin → Landing pages); the same
 * actions serve both, and every list/order operation stays inside the section's own page.
 */
async function revalidateHome(pageId: string | null = null) {
  if (!pageId) {
    revalidatePath("/");
    revalidatePath("/admin/home-page");
    return;
  }
  const p = await db.landingPage.findUnique({ where: { id: pageId }, select: { slug: true } });
  if (p) revalidatePath(landingPath(p.slug));
  revalidatePath("/admin/landing-pages");
  revalidatePath(`/admin/landing-pages/${pageId}`);
}
const listHref = (pageId: string | null) => (pageId ? `/admin/landing-pages/${pageId}` : "/admin/home-page");
const where = (s: { pageId: string | null }) => (s.pageId ? "landing page" : "home section");

const nameOf = (s: { title: string | null; type: string }) => s.title || (isSectionType(s.type) ? SECTION_INFO[s.type].label : s.type);
const BANNER_URL = /^\/api\/media\/banners\/([a-f0-9]{32}\.(?:jpg|png|webp))$/;

/** Deletes an uploaded banner picture once no section and no pop-up uses it any more. */
async function dropImageIfUnused(url: string | undefined | null) {
  const m = url?.match(BANNER_URL);
  if (!m) return;
  const [inSections, inSettings] = await Promise.all([
    db.homeSection.count({ where: { config: { contains: m[1] } } }),
    db.setting.count({ where: { value: { contains: m[1] } } }),
  ]);
  if (!inSections && !inSettings) await deleteImage(m[1]).catch(() => {});
}

async function upload(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size === 0) return null;
  try {
    const saved = await saveImage(file);
    return `/api/media/banners/${saved.fileName}`;
  } catch (e) {
    throw new UserError(e instanceof Error ? e.message.replace(/photo/gi, "picture") : "That picture couldn't be uploaded");
  }
}

async function nextSortOrder(pageId: string | null) {
  const max = (await db.homeSection.aggregate({ where: { pageId }, _max: { sortOrder: true } }))._max.sortOrder ?? 0;
  return max + 10;
}

export async function addSection(_prev: Result, fd: FormData): Promise<Result> {
  let id: string | null = null;
  try {
    const u = await guard();
    const type = str(fd, "type");
    if (!isSectionType(type)) return { error: "Choose a section type" };
    const pageId = str(fd, "pageId") || null;
    let pageTitle = "";
    if (pageId) {
      const page = await db.landingPage.findUnique({ where: { id: pageId }, select: { title: true, _count: { select: { sections: true } } } });
      if (!page) return { error: "This landing page no longer exists" };
      if (page._count.sections >= LP_LIMITS.maxSections) return { error: `A landing page can have at most ${LP_LIMITS.maxSections} sections` };
      pageTitle = page.title;
    }
    const s = await db.homeSection.create({
      data: { type, pageId, title: `New ${SECTION_INFO[type].label.toLowerCase()}`, config: JSON.stringify(defaultConfig(type)), isActive: !!pageId, sortOrder: await nextSortOrder(pageId) },
    });
    await logActivity(u.phone, "content", pageId ? "added landing page section" : "added home section", {
      target: nameOf(s), targetId: s.id, detail: pageId ? `${SECTION_INFO[type].label} on “${pageTitle}”` : `${SECTION_INFO[type].label}, switched off`,
    });
    await revalidateHome(pageId);
    id = s.id;
  } catch (e) {
    return fail(e);
  }
  redirect(`/admin/home-page/${id}?created=1`);
}

export async function saveSection(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const before = await db.homeSection.findUnique({ where: { id } });
    if (!before || !isSectionType(before.type)) return { error: "This section no longer exists" };
    const type = before.type as SectionType;

    const title = str(fd, "title");
    if (title.length > 80) return { error: "Keep the name under 80 characters" };
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(str(fd, "config") || "{}");
    } catch {
      return { error: "The settings couldn't be read. Reload the page and try again." };
    }
    // A new picture replaces the address typed in.
    const uploaded = await upload(fd.get("image"));
    if (uploaded) raw.imageUrl = uploaded;
    const parsed = parseConfig(type, raw);
    if (!parsed.ok) return { error: parsed.error };
    const config = parsed.config as Record<string, unknown>;

    // Type-specific checks that need the database.
    if (type === "PRODUCTS") {
      const c = parsed.config as { source: string; categoryId: string; productIds: string[] };
      if (c.source === "category" && !(c.categoryId && (await db.category.findUnique({ where: { id: c.categoryId }, select: { id: true } })))) return { error: "Choose the category to show" };
      if (c.source === "picked") {
        if (!c.productIds.length) return { error: "Pick at least one product" };
        if ((await db.product.count({ where: { id: { in: c.productIds } } })) !== c.productIds.length) return { error: "Some picked products no longer exist. Reload and try again." };
      }
    }
    if (type === "FLASH_SALE") {
      const c = parsed.config as { offerId: string };
      const o = c.offerId ? await db.offer.findUnique({ where: { id: c.offerId } }) : null;
      if (!o) return { error: "Choose the offer for this flash sale" };
      if (!o.showCountdown || !o.endsAt) return { error: `Turn on “Show countdown” and set an end date on the offer “${o.name}” first` };
    }
    if (type === "TESTIMONIALS") {
      const c = parsed.config as { source: string; quotes: unknown[] };
      if (c.source === "manual" && !c.quotes.length) return { error: "Add at least one quote, or switch to customer reviews" };
    }
    if (type === "REELS") {
      const c = parsed.config as { reels: { url: string; imageUrl: string }[] };
      if (c.reels.some((r) => r.url.includes("REPLACEME"))) return { error: "Replace the sample reel with the address of one of your Instagram reels" };
    }
    if (type === "BANNER" || type === "TEXT") {
      const c = parsed.config as { imageUrl: string; imageAlt: string; headline?: string; heading?: string; layout?: string };
      if (type === "BANNER" && !c.headline && !c.imageUrl) return { error: "Add a headline or a picture" };
      if (type === "BANNER" && c.layout === "split" && !c.imageUrl) return { error: "A picture-beside-text banner needs a picture" };
      if (type === "BANNER" && c.layout === "cover" && !c.imageUrl) return { error: "A picture-behind-text banner needs a picture" };
      if (c.imageUrl && !c.imageAlt) return { error: "Describe the picture in a few words (for screen readers and Google)" };
    }

    const startsAt = fromIstInput(str(fd, "startsAt"));
    const endsAt = fromIstInput(str(fd, "endsAt"));
    if ((startsAt && isNaN(+startsAt)) || (endsAt && isNaN(+endsAt))) return { error: "Check the schedule dates" };
    if (startsAt && endsAt && endsAt <= startsAt) return { error: "The end must be after the start" };
    const isActive = fd.get("isActive") === "on";

    await db.homeSection.update({ where: { id }, data: { title: title || null, config: JSON.stringify(config), startsAt, endsAt, isActive } });
    const oldImage = (parseSection(before)?.config as { imageUrl?: string } | undefined)?.imageUrl;
    if (oldImage && oldImage !== config.imageUrl) await dropImageIfUnused(oldImage);
    await logActivity(u.phone, "content", `updated ${where(before)}`, {
      target: title || SECTION_INFO[type].label, targetId: id,
      detail: `${SECTION_INFO[type].label}${isActive ? "" : " (off)"}${startsAt || endsAt ? ", scheduled" : ""}${uploaded ? ", new picture" : ""}`,
    });
    await revalidateHome(before.pageId);
    revalidatePath(`/admin/home-page/${id}`);
    return { ...done(uploaded ? "Saved, with the new picture." : before.pageId ? "Saved." : "Saved. The home page shows the change now."), ...(uploaded ? { imageUrl: uploaded } : {}) };
  } catch (e) {
    return fail(e);
  }
}

export async function moveSection(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const dir = str(fd, "dir") === "up" ? -1 : 1;
    const me = await db.homeSection.findUnique({ where: { id }, select: { pageId: true } });
    if (!me) return { error: "This section no longer exists" };
    const rows = await db.homeSection.findMany({ where: { pageId: me.pageId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, title: true, type: true } });
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0) return { error: "This section no longer exists" };
    const j = i + dir;
    if (j < 0 || j >= rows.length) return done();
    [rows[i], rows[j]] = [rows[j], rows[i]];
    // Renumber everything (10, 20, 30…) so gaps and ties never build up.
    await db.$transaction(rows.map((r, k) => db.homeSection.update({ where: { id: r.id }, data: { sortOrder: (k + 1) * 10 } })));
    await logActivity(u.phone, "content", `moved ${where(me)}`, { target: nameOf(rows[j]), targetId: id, detail: `${dir < 0 ? "up" : "down"} to position ${j + 1}` });
    await revalidateHome(me.pageId);
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function toggleSection(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const s = await db.homeSection.findUnique({ where: { id } });
    if (!s) return { error: "This section no longer exists" };
    if (!s.isActive && !parseSection(s)) return { error: "Fix this section's settings before turning it on" };
    await db.homeSection.update({ where: { id }, data: { isActive: !s.isActive } });
    await logActivity(u.phone, "content", `turned ${where(s)} ${s.isActive ? "off" : "on"}`, { target: nameOf(s), targetId: id });
    await revalidateHome(s.pageId);
    revalidatePath(`/admin/home-page/${id}`);
    return done(s.isActive ? "Turned off." : "Turned on.");
  } catch (e) {
    return fail(e);
  }
}

export async function duplicateSection(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const s = await db.homeSection.findUnique({ where: { id } });
    if (!s) return { error: "This section no longer exists" };
    // Copies go right below the original, switched off.
    if (s.pageId && (await db.homeSection.count({ where: { pageId: s.pageId } })) >= LP_LIMITS.maxSections) return { error: `A landing page can have at most ${LP_LIMITS.maxSections} sections` };
    const rows = await db.homeSection.findMany({ where: { pageId: s.pageId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } });
    const copy = await db.homeSection.create({
      data: { pageId: s.pageId, type: s.type, title: `Copy of ${nameOf(s)}`.slice(0, 80), config: s.config, startsAt: s.startsAt, endsAt: s.endsAt, isActive: false, sortOrder: 0 },
    });
    const order = rows.flatMap((r) => (r.id === id ? [r.id, copy.id] : [r.id]));
    await db.$transaction(order.map((rid, k) => db.homeSection.update({ where: { id: rid }, data: { sortOrder: (k + 1) * 10 } })));
    await logActivity(u.phone, "content", `duplicated ${where(s)}`, { target: copy.title ?? "", targetId: copy.id, detail: `from ${nameOf(s)}` });
    await revalidateHome(s.pageId);
    return done("Copied (switched off, just below the original).");
  } catch (e) {
    return fail(e);
  }
}

export async function deleteSection(_prev: Result, fd: FormData): Promise<Result> {
  let fromEditor = false;
  let back = "/admin/home-page";
  try {
    const u = await guard();
    const id = str(fd, "id");
    fromEditor = str(fd, "from") === "editor";
    const s = await db.homeSection.findUnique({ where: { id } });
    if (!s) return { error: "This section no longer exists" };
    await db.homeSection.delete({ where: { id } });
    await dropImageIfUnused((parseSection(s)?.config as { imageUrl?: string } | undefined)?.imageUrl);
    await logActivity(u.phone, "content", `deleted ${where(s)}`, { target: nameOf(s), targetId: id, detail: isSectionType(s.type) ? SECTION_INFO[s.type].label : s.type });
    await revalidateHome(s.pageId);
    back = listHref(s.pageId);
    if (!fromEditor) return done("Deleted.");
  } catch (e) {
    return fail(e);
  }
  redirect(`${back}?deleted=1`);
}

/* ---------------- Welcome pop-up ---------------- */

export async function saveWelcomePopup(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const on = fd.get("popupOn") === "on";
    const headline = str(fd, "popupHeadline");
    const text = str(fd, "popupText");
    const code = str(fd, "popupCoupon").toUpperCase();
    const delay = Number(str(fd, "popupDelay") || POPUP_DEFAULTS.delaySeconds);
    const days = Number(str(fd, "popupDays") || POPUP_DEFAULTS.againAfterDays);
    let image = str(fd, "popupImage");
    const removeImage = fd.get("popupImageRemove") === "on";

    if (headline.length > 80) return { error: "Keep the headline under 80 characters" };
    if (text.length > 240) return { error: "Keep the message under 240 characters" };
    if (!Number.isInteger(delay) || delay < 0 || delay > 120) return { error: "Delay must be a whole number of seconds from 0 to 120" };
    if (!Number.isInteger(days) || days < 1 || days > 365) return { error: "“Show again after” must be from 1 to 365 days" };
    if (code) {
      const c = await db.coupon.findUnique({ where: { code } });
      if (!c) return { error: `There's no coupon with the code ${code}` };
      if (!couponIsLive(c)) return { error: `Coupon ${code} isn't active right now (switched off, outside its dates or used up)` };
    }
    if (on && !headline) return { error: "Add a headline, or switch the pop-up off" };
    if (on && !code) return { error: "Choose the coupon to offer, or switch the pop-up off" };

    const before = await db.setting.findUnique({ where: { key: popupKey("image") } });
    const uploaded = await upload(fd.get("popupImageFile"));
    if (uploaded) image = uploaded;
    if (removeImage) image = "";
    if (image && !BANNER_URL.test(image)) image = before?.value ?? "";

    const values: Record<keyof WelcomePopupSettings, string> = {
      on: on ? "1" : "0", headline, text, couponCode: code, image, delaySeconds: String(delay), againAfterDays: String(days),
    };
    await db.$transaction(
      (Object.keys(values) as (keyof WelcomePopupSettings)[]).map((k) =>
        db.setting.upsert({ where: { key: popupKey(k) }, update: { value: values[k] }, create: { key: popupKey(k), value: values[k] } }),
      ),
    );
    if (before?.value && before.value !== image) await dropImageIfUnused(before.value);
    await logActivity(u.phone, "content", "updated welcome pop-up", { target: "Welcome pop-up", detail: `${on ? "on" : "off"}${code ? `, coupon ${code}` : ""}, after ${delay}s, again after ${days} days` });
    revalidatePath("/", "layout");
    revalidatePath("/admin/content");
    return done(on ? "Saved. New visitors will see the pop-up." : "Saved. The pop-up is off.");
  } catch (e) {
    return fail(e);
  }
}
