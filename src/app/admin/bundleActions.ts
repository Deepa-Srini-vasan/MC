"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { saveImage, deleteImage } from "@/lib/content/uploads";
import { BOX_PCT_MAX, BOX_SIZE_MAX, BOX_SIZE_MIN, describeBox } from "@/lib/catalog/bundleMath";

/** Admin → Build-a-box (guarded by the "products" area). */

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

const IST_START = "T00:00:00+05:30";
const IST_END = "T23:59:59+05:30";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function parseDate(v: string, suffix: string, label: string) {
  if (!v) return null;
  const d = new Date(v + suffix);
  if (!DATE_RE.test(v) || isNaN(+d)) throw new UserError(`${label} isn't a valid date`);
  return d;
}

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const IMAGE_PREFIX = "/api/media/bundles/";

function revalidateAll(id?: string, slug?: string) {
  revalidatePath("/admin/bundles");
  if (id) revalidatePath(`/admin/bundles/${id}`);
  revalidatePath("/boxes");
  if (slug) revalidatePath(`/boxes/${slug}`);
}

async function readBundle(fd: FormData, id?: string) {
  const name = str(fd, "name");
  if (name.length < 2 || name.length > 80) throw new UserError("Name must be 2 to 80 characters");
  const slug = slugify(str(fd, "slug") || name);
  if (slug.length < 2) throw new UserError("Web address must have at least 2 letters or numbers");
  if (await db.bundle.findFirst({ where: { slug, ...(id ? { id: { not: id } } : {}) }, select: { id: true } })) {
    throw new UserError(`Another box already uses the web address “${slug}”`);
  }
  const description = str(fd, "description").slice(0, 400) || null;
  const pricing = str(fd, "pricing");
  if (pricing !== "FIXED_PRICE" && pricing !== "PERCENT_OFF") throw new UserError("Choose how the box is priced");
  let value: number;
  if (pricing === "FIXED_PRICE") {
    value = Math.round(Number(str(fd, "value").replace(/[^\d.]/g, "")) * 100);
    if (!(value > 0) || value > 10_000_000) throw new UserError("Enter the box price in ₹ (more than ₹0)");
  } else {
    value = Number(str(fd, "value"));
    if (!Number.isInteger(value) || value < 1 || value > BOX_PCT_MAX) throw new UserError(`Percent off must be a whole number from 1 to ${BOX_PCT_MAX}`);
  }
  const boxSize = Number(str(fd, "boxSize"));
  if (!Number.isInteger(boxSize) || boxSize < BOX_SIZE_MIN || boxSize > BOX_SIZE_MAX) throw new UserError(`Box size must be a whole number from ${BOX_SIZE_MIN} to ${BOX_SIZE_MAX}`);
  const maxPerItem = str(fd, "maxPerItem") ? Number(str(fd, "maxPerItem")) : 0;
  if (!Number.isInteger(maxPerItem) || maxPerItem < 0 || maxPerItem > boxSize) throw new UserError("Max of each pack must be 0 (no limit) up to the box size");
  const categoryIds = [...new Set(fd.getAll("categoryIds").map((v) => String(v).trim()).filter(Boolean))].slice(0, 100);
  const productIds = [...new Set(fd.getAll("productIds").map((v) => String(v).trim()).filter(Boolean))].slice(0, 300);
  if (!categoryIds.length && !productIds.length) throw new UserError("Pick at least one category or product for the box");
  const [cats, prods] = await Promise.all([
    categoryIds.length ? db.category.count({ where: { id: { in: categoryIds } } }) : 0,
    productIds.length ? db.product.count({ where: { id: { in: productIds } } }) : 0,
  ]);
  if (cats !== categoryIds.length || prods !== productIds.length) throw new UserError("Some of the chosen items no longer exist. Reload the page and try again.");
  const startsAt = parseDate(str(fd, "startsAt"), IST_START, "Start date");
  const endsAt = parseDate(str(fd, "endsAt"), IST_END, "End date");
  if (startsAt && endsAt && endsAt < startsAt) throw new UserError("The end date must be on or after the start date");
  const sortOrder = str(fd, "sortOrder") ? Number(str(fd, "sortOrder")) : 0;
  if (!Number.isInteger(sortOrder) || sortOrder < -1000 || sortOrder > 1000) throw new UserError("Sort order must be a whole number from -1000 to 1000");
  return {
    name, slug, description, pricing, value, boxSize, maxPerItem, categoryIds: categoryIds.join(","), productIds: productIds.join(","),
    startsAt, endsAt, sortOrder, isActive: fd.get("isActive") === "on",
  };
}

async function upload(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size === 0) return null;
  try {
    return IMAGE_PREFIX + (await saveImage(file)).fileName;
  } catch (e) {
    throw new UserError(e instanceof Error ? e.message.replace(/photo/gi, "picture") : "That picture couldn't be uploaded");
  }
}

/** Removes an uploaded box picture once no box points at it. */
async function dropImage(url: string | null | undefined) {
  if (!url?.startsWith(IMAGE_PREFIX)) return;
  if (await db.bundle.count({ where: { image: url } })) return;
  await deleteImage(url.slice(IMAGE_PREFIX.length)).catch(() => {});
}

const summary = (d: { pricing: string; value: number; boxSize: number; maxPerItem: number; isActive: boolean }) =>
  `${describeBox(d)}${d.maxPerItem ? `, max ${d.maxPerItem} each` : ""}, ${d.isActive ? "on" : "off"}`;

export async function saveBundle(_prev: Result, fd: FormData): Promise<Result> {
  let createdId: string | null = null;
  let uploaded: string | null = null;
  try {
    const u = await guard();
    const id = str(fd, "id");
    const data = await readBundle(fd, id || undefined);
    uploaded = await upload(fd.get("image"));
    if (id) {
      const before = await db.bundle.findUnique({ where: { id } });
      if (!before) return { error: "This box no longer exists" };
      const image = uploaded ?? (fd.get("removeImage") === "on" ? null : before.image);
      await db.bundle.update({ where: { id }, data: { ...data, image } });
      uploaded = null;
      if (before.image !== image) await dropImage(before.image);
      await logActivity(u.phone, "products", "updated box", { target: data.name, targetId: id, detail: summary(data) });
      revalidateAll(id, data.slug);
      if (before.slug !== data.slug) revalidatePath(`/boxes/${before.slug}`);
      return done("Saved.");
    }
    if (data.endsAt && data.endsAt < new Date()) return { error: "The end date is already in the past" };
    const b = await db.bundle.create({ data: { ...data, image: uploaded } });
    uploaded = null;
    await logActivity(u.phone, "products", "created box", { target: b.name, targetId: b.id, detail: summary(data) });
    revalidateAll(b.id, b.slug);
    createdId = b.id;
  } catch (e) {
    if (uploaded) await deleteImage(uploaded.slice(IMAGE_PREFIX.length)).catch(() => {});
    return fail(e);
  }
  redirect(`/admin/bundles/${createdId}?created=1`);
}

export async function toggleBundle(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const b = await db.bundle.findUnique({ where: { id } });
    if (!b) return { error: "This box no longer exists" };
    await db.bundle.update({ where: { id }, data: { isActive: !b.isActive } });
    await logActivity(u.phone, "products", b.isActive ? "turned box off" : "turned box on", { target: b.name, targetId: id });
    revalidateAll(id, b.slug);
    return done(b.isActive ? "Turned off." : "Turned on.");
  } catch (e) {
    return fail(e);
  }
}

export async function deleteBundle(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const b = await db.bundle.findUnique({ where: { id } });
    if (!b) return { error: "This box no longer exists" };
    const used = await db.orderItem.count({ where: { bundleId: id } });
    if (used > 0) {
      if (b.isActive) await db.bundle.update({ where: { id }, data: { isActive: false } });
      await logActivity(u.phone, "products", "turned box off", { target: b.name, targetId: id, detail: "delete requested, but it is on orders" });
      revalidateAll(id, b.slug);
      return { error: `${b.name} is on past orders, so it was turned off instead of deleted (orders and reports still refer to it).` };
    }
    await db.bundle.delete({ where: { id } });
    await dropImage(b.image);
    await logActivity(u.phone, "products", "deleted box", { target: b.name, targetId: id });
    revalidateAll(undefined, b.slug);
  } catch (e) {
    return fail(e);
  }
  redirect("/admin/bundles?deleted=1");
}
