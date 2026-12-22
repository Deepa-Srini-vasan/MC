"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { saveImage, deleteImage, MAX_IMAGE_BYTES } from "@/lib/content/uploads";
import { libraryFile, libraryUrl } from "@/lib/content/mediaRules";
import { parentProblem } from "@/lib/catalog/categoryTree";
import { RECS_TAG } from "@/lib/catalog/recommendations";
import { needsApproval, submitChange } from "@/lib/catalog/productApproval";

/** Product approval: a manager's photo change on a live product waits for an admin. Returns the message, or null to go ahead. */
async function holdPhoto(u: { role: string; phone: string }, product: { id: string; name: string; isActive: boolean; imageUrl: string | null }, imageUrl: string | null) {
  if (!product.isActive || !(await needsApproval(u))) return null;
  await submitChange({ productId: product.id, changes: { imageUrl }, before: { imageUrl: product.imageUrl }, actor: u.phone });
  await logActivity(u.phone, "products", "asked to change product photo", { target: product.name, targetId: product.id, detail: "Waiting for approval" });
  revalidatePath(`/admin/products/${product.id}`);
  return "Sent for approval. The store keeps the current photo until an admin approves the new one.";
}

/** Result shape shared by every catalogue action (shown inline by ActionForm). */
type Result = { error?: string; ok?: boolean; message?: string; at?: number } | undefined;

class UserError extends Error {}

async function guard(area: string) {
  const u = await requireStaff(area);
  if (!u) throw new UserError("You don't have access to this area");
  if (u.mustChangePassword) throw new UserError("Set your own password first");
  return u;
}

const paise = (v: FormDataEntryValue | null) => Math.round(Number(String(v ?? "0").replace(/[^\d.]/g, "")) * 100);
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const done = (message?: string): Result => ({ ok: true, message, at: Date.now() });
const fail = (e: unknown): Result => {
  if (e instanceof UserError) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong. Please try again." };
};

/* ---------- Revalidation ---------- */

function revalidateStore(productSlug?: string) {
  revalidatePath("/");
  revalidatePath("/c/[slug]", "page");
  revalidatePath("/search");
  if (productSlug) revalidatePath(`/p/${productSlug}`);
}

/* ---------- Categories ---------- */

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function saveCategory(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const name = str(fd, "name");
    const slug = str(fd, "slug").toLowerCase();
    const description = str(fd, "description") || null;
    if (name.length < 2 || name.length > 60) return { error: "Category name must be 2 to 60 characters" };
    if (!SLUG_RE.test(slug) || slug.length > 60) return { error: "URL slug can only use lowercase letters, numbers and single hyphens (e.g. millet-noodles)" };
    if (slug === "all") return { error: "“all” is reserved for the All products page. Choose another slug." };
    if (description && description.length > 300) return { error: "Keep the description under 300 characters" };
    const clash = await db.category.findFirst({ where: { slug, NOT: id ? { id } : undefined } });
    if (clash) return { error: `The slug “${slug}” is already used by ${clash.name}` };
    const parentId = str(fd, "parentId") || null;
    const all = await db.category.findMany({ select: { id: true, parentId: true, name: true, sortOrder: true } });
    const problem = parentProblem(id || null, parentId, all);
    if (problem) return { error: problem };
    // New position: last among its new siblings.
    const endOf = (pid: string | null) => Math.max(0, ...all.filter((c) => c.parentId === pid && c.id !== id).map((c) => c.sortOrder)) + 1;
    const parentName = parentId ? all.find((c) => c.id === parentId)?.name : null;

    if (id) {
      const before = await db.category.findUnique({ where: { id } });
      if (!before) return { error: "This category no longer exists" };
      const moved = before.parentId !== parentId;
      await db.category.update({ where: { id }, data: { name, slug, description, parentId, ...(moved ? { sortOrder: endOf(parentId) } : {}) } });
      const details = [
        before.slug !== slug ? `slug ${before.slug} → ${slug}` : "",
        moved ? (parentName ? `now under ${parentName}` : "now a main category") : "",
      ].filter(Boolean).join(", ");
      await logActivity(u.phone, "categories", "updated category", { target: name, targetId: id, detail: details || undefined });
    } else {
      const c = await db.category.create({ data: { name, slug, description, parentId, sortOrder: endOf(parentId) } });
      await logActivity(u.phone, "categories", "added category", { target: name, targetId: c.id, detail: parentName ? `under ${parentName}` : undefined });
    }
    revalidatePath("/admin/categories");
    revalidatePath("/admin/products");
    revalidateStore();
    return done(id ? "Saved." : `Added ${name}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function moveCategory(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const dir = str(fd, "dir") === "up" ? -1 : 1;
    const me = await db.category.findUnique({ where: { id }, select: { parentId: true } });
    if (!me) return { error: "This category no longer exists" };
    // Moves happen among siblings: main categories, or the sub-categories of one main category.
    const all = await db.category.findMany({ where: { parentId: me.parentId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
    const i = all.findIndex((c) => c.id === id);
    const j = i + dir;
    if (i < 0) return { error: "This category no longer exists" };
    if (j < 0 || j >= all.length) return done();
    [all[i], all[j]] = [all[j], all[i]];
    // Renumber 1..n so the order is always unambiguous, even if older rows shared a number.
    await db.$transaction(all.map((c, n) => db.category.update({ where: { id: c.id }, data: { sortOrder: n + 1 } })));
    await logActivity(u.phone, "categories", "reordered categories", { target: all[j].name, targetId: id, detail: `moved ${dir < 0 ? "up" : "down"}` });
    revalidatePath("/admin/categories");
    revalidateStore();
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCategory(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const c = await db.category.findUnique({ where: { id }, include: { _count: { select: { products: true, children: true } } } });
    if (!c) return { error: "This category no longer exists" };
    if (c._count.children > 0) return { error: `${c.name} has ${c._count.children} sub-categor${c._count.children === 1 ? "y" : "ies"}. Move or delete them first, or switch it off instead.` };
    if (c._count.products > 0) {
      return { error: `${c.name} still has ${c._count.products} product${c._count.products === 1 ? "" : "s"}. Move them to another category (on each product's page) before deleting it, or switch it off instead.` };
    }
    await db.category.delete({ where: { id } });
    await logActivity(u.phone, "categories", "deleted category", { target: c.name, targetId: id });
    revalidatePath("/admin/categories");
    revalidateStore();
    return done(`Deleted ${c.name}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function toggleCategory(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const c = await db.category.findUnique({ where: { id }, include: { _count: { select: { products: true, children: true } } } });
    if (!c) return { error: "This category no longer exists" };
    await db.category.update({ where: { id }, data: { isActive: !c.isActive } });
    await logActivity(u.phone, "categories", c.isActive ? "switched category off" : "switched category on", { target: c.name, targetId: id });
    revalidatePath("/admin/categories");
    revalidatePath("/admin/products");
    revalidateStore();
    if (!c.isActive) return done(`${c.name} is back on the store.`);
    const hidden = [c._count.products && `${c._count.products} product${c._count.products === 1 ? "" : "s"}`, c._count.children && `${c._count.children} sub-categor${c._count.children === 1 ? "y" : "ies"}`].filter(Boolean).join(" and ");
    const many = c._count.products + c._count.children > 1;
    return done(`${c.name} is switched off${hidden ? `; its ${hidden} ${many ? "are" : "is"} hidden from the store too` : ""}.`);
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Product photos ---------- */

const PHOTO_PATH = "/api/media/products/";
/** The stored file name if imageUrl points at a photo uploaded through the admin, else null. */
function uploadedFile(imageUrl: string | null | undefined) {
  const m = imageUrl?.match(/\/api\/media\/products\/([a-f0-9]{32}\.(?:jpg|png|webp))$/);
  return m ? m[1] : null;
}

/** Deletes an uploaded photo file unless another product (e.g. a duplicate) still uses it. */
async function releasePhoto(imageUrl: string | null | undefined, exceptProductId: string) {
  const file = uploadedFile(imageUrl);
  if (!file) return;
  const others = await db.product.count({ where: { id: { not: exceptProductId }, imageUrl: { endsWith: PHOTO_PATH + file } } });
  if (others === 0) await deleteImage(file);
}

export async function uploadProductPhoto(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const file = fd.get("photo");
    if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo to upload" };
    if (file.size > MAX_IMAGE_BYTES) return { error: "The photo must be under 5 MB. Try exporting it smaller (around 1500 × 1500 px is plenty)." };
    const product = await db.product.findUnique({ where: { id } });
    if (!product) return { error: "This product no longer exists" };
    let saved;
    try {
      saved = await saveImage(file);
    } catch (e) {
      return { error: e instanceof Error ? e.message.replace(/^Photos/, "The photo").replace(/^Each photo/, "The photo") : "Could not save the photo" };
    }
    const heldUp = await holdPhoto(u, product, `${PHOTO_PATH}${saved.fileName}`);
    if (heldUp) return done(heldUp);
    // Stored as an absolute URL so it passes the product form's URL check.
    await db.product.update({ where: { id }, data: { imageUrl: `${PHOTO_PATH}${saved.fileName}` } });
    await releasePhoto(product.imageUrl, id);
    await logActivity(u.phone, "products", "uploaded product photo", { target: product.name, targetId: id, detail: `${Math.round(saved.sizeBytes / 1024)} KB` });
    revalidatePath(`/admin/products/${id}`);
    revalidatePath("/admin/products");
    revalidateStore(product.slug);
    return done("Photo uploaded.");
  } catch (e) {
    return fail(e);
  }
}

/** Uses a Media library picture as the product photo (field "picture" = /api/media/library/<file>). */
export async function setProductPhotoFromLibrary(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const file = libraryFile(str(fd, "picture"));
    if (!file) return { error: "Choose a picture from the library first" };
    const [product, asset] = await Promise.all([db.product.findUnique({ where: { id } }), db.mediaAsset.findUnique({ where: { fileName: file } })]);
    if (!product) return { error: "This product no longer exists" };
    if (!asset) return { error: "That picture is no longer in the library" };
    const heldLib = await holdPhoto(u, product, libraryUrl(file));
    if (heldLib) return done(heldLib);
    await db.product.update({ where: { id }, data: { imageUrl: libraryUrl(file) } });
    await releasePhoto(product.imageUrl, id);
    await logActivity(u.phone, "products", "chose product photo from library", { target: product.name, targetId: id, detail: asset.title });
    revalidatePath(`/admin/products/${id}`);
    revalidatePath("/admin/products");
    revalidatePath("/admin/media");
    revalidateStore(product.slug);
    return done("Photo set from the library.");
  } catch (e) {
    return fail(e);
  }
}

export async function removeProductPhoto(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const product = await db.product.findUnique({ where: { id } });
    if (!product) return { error: "This product no longer exists" };
    if (!product.imageUrl) return done();
    const heldRm = await holdPhoto(u, product, null);
    if (heldRm) return done(heldRm);
    await db.product.update({ where: { id }, data: { imageUrl: null } });
    await releasePhoto(product.imageUrl, id);
    await logActivity(u.phone, "products", "removed product photo", { target: product.name, targetId: id });
    revalidatePath(`/admin/products/${id}`);
    revalidatePath("/admin/products");
    revalidateStore(product.slug);
    return done("Photo removed. The store shows the illustration instead.");
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Products ---------- */

export async function toggleProductVisibility(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const p = await db.product.findUnique({ where: { id } });
    if (!p) return { error: "This product no longer exists" };
    if (!p.isActive && (await needsApproval(u))) {
      await submitChange({ productId: id, changes: { isActive: true }, before: { isActive: false }, actor: u.phone });
      await logActivity(u.phone, "products", "asked to make product live", { target: p.name, targetId: id, detail: "Waiting for approval" });
      revalidatePath(`/admin/products/${id}`);
      return done("Sent for approval. It goes live when an admin approves it.");
    }
    await db.product.update({ where: { id }, data: { isActive: !p.isActive } });
    await logActivity(u.phone, "products", p.isActive ? "hid product" : "made product live", { target: p.name, targetId: id });
    revalidatePath(`/admin/products/${id}`);
    revalidatePath("/admin/products");
    revalidateStore(p.slug);
    return done(p.isActive ? "Hidden from the store." : "Now live on the store.");
  } catch (e) {
    return fail(e);
  }
}

async function freeSlug(base: string) {
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (!(await db.product.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
}

async function freeSku(base: string, taken: Set<string>) {
  for (let n = 1; ; n++) {
    const sku = n === 1 ? base : `${base}-${n}`;
    if (taken.has(sku)) continue;
    if (!(await db.variant.findUnique({ where: { sku }, select: { id: true } }))) {
      taken.add(sku);
      return sku;
    }
  }
}

export async function duplicateProduct(_prev: Result, fd: FormData): Promise<Result> {
  let newId: string;
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const p = await db.product.findUnique({ where: { id }, include: { variants: { orderBy: { sortOrder: "asc" }, include: { tierPrices: true } } } });
    if (!p) return { error: "This product no longer exists" };
    const slug = await freeSlug(`${p.slug}-copy`);
    const taken = new Set<string>();
    const variants = [];
    for (const v of p.variants) {
      variants.push({
        sku: await freeSku(`${v.sku}-COPY`, taken),
        label: v.label, netGrams: v.netGrams, mrpPaise: v.mrpPaise, pricePaise: v.pricePaise, weightGrams: v.weightGrams,
        sortOrder: v.sortOrder, isActive: v.isActive, casePack: v.casePack, b2bMinCases: v.b2bMinCases,
        tierPrices: { create: v.tierPrices.map((t) => ({ tier: t.tier, pricePaise: t.pricePaise })) },
      });
    }
     
    const { id: _id, createdAt: _c, updatedAt: _u, variants: _v, ...fields } = p;
     
    const copy = await db.product.create({
      data: { ...fields, slug, name: `${p.name} (copy)`, isActive: false, isBestSeller: false, variants: { create: variants } },
    });
    newId = copy.id;
    await logActivity(u.phone, "products", "duplicated product", { target: copy.name, targetId: copy.id, detail: `copied from ${p.name} (${p.variants.length} pack sizes, hidden)` });
    revalidatePath("/admin/products");
  } catch (e) {
    return fail(e);
  }
  redirect(`/admin/products/${newId}?copied=1`);
}

export async function deleteProduct(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const p = await db.product.findUnique({
      where: { id },
      include: { variants: { include: { _count: { select: { orderItems: true, quoteItems: true, subscriptionItems: true } } } } },
    });
    if (!p) return { error: "This product no longer exists" };
    const orders = p.variants.reduce((s, v) => s + v._count.orderItems, 0);
    const quotes = p.variants.reduce((s, v) => s + v._count.quoteItems, 0);
    const subs = p.variants.reduce((s, v) => s + v._count.subscriptionItems, 0);
    if (orders > 0) return { error: `${p.name} appears on ${orders} order line${orders === 1 ? "" : "s"}, so it can't be deleted (invoices and reports need it). Hide it instead.` };
    if (quotes > 0 || subs > 0) {
      return { error: `${p.name} is part of ${[quotes && `${quotes} business quote line(s)`, subs && `${subs} subscription(s)`].filter(Boolean).join(" and ")}, so it can't be deleted. Hide it instead.` };
    }
    await db.product.delete({ where: { id } }); // pack sizes, stock batches, tier prices and reviews go with it
    await releasePhoto(p.imageUrl, id);
    await logActivity(u.phone, "products", "deleted product", { target: p.name, targetId: id, detail: `${p.variants.length} pack sizes` });
    revalidatePath("/admin/products");
    revalidateStore(p.slug);
  } catch (e) {
    return fail(e);
  }
  redirect("/admin/products?deleted=1");
}

export async function deleteVariant(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const v = await db.variant.findUnique({
      where: { id },
      include: { product: true, _count: { select: { orderItems: true, batches: true, quoteItems: true, subscriptionItems: true } } },
    });
    if (!v) return { error: "This pack size no longer exists" };
    const c = v._count;
    if (c.orderItems + c.batches + c.quoteItems + c.subscriptionItems > 0) {
      const why = [
        c.orderItems && `${c.orderItems} order line${c.orderItems === 1 ? "" : "s"}`,
        c.batches && `${c.batches} stock batch${c.batches === 1 ? "" : "es"}`,
        c.quoteItems && `${c.quoteItems} quote line${c.quoteItems === 1 ? "" : "s"}`,
        c.subscriptionItems && `${c.subscriptionItems} subscription${c.subscriptionItems === 1 ? "" : "s"}`,
      ].filter(Boolean).join(", ");
      if (v.isActive) {
        await db.variant.update({ where: { id }, data: { isActive: false } });
        await logActivity(u.phone, "products", "deactivated pack size", { target: `${v.sku} · ${v.label}`, targetId: v.productId, detail: `kept because of ${why}` });
      }
      revalidatePath(`/admin/products/${v.productId}`);
      revalidateStore(v.product.slug);
      return { error: `${v.label} has ${why}, so it was ${v.isActive ? "switched off (no longer sold)" : "left switched off"} instead of deleted.` };
    }
    await db.variant.delete({ where: { id } });
    await logActivity(u.phone, "products", "deleted pack size", { target: `${v.sku} · ${v.label}`, targetId: v.productId });
    revalidatePath(`/admin/products/${v.productId}`);
    revalidatePath("/admin/products");
    revalidateStore(v.product.slug);
    return done();
  } catch (e) {
    return fail(e);
  }
}

/* ---------- "Goes well with" (staff-picked pairings) ---------- */

const MAX_PAIRINGS = 4;

export async function saveProductPairings(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("products");
    const id = str(fd, "id");
    const p = await db.product.findUnique({ where: { id }, include: { pairings: { orderBy: { sort: "asc" }, include: { pairedProduct: { select: { name: true } } } } } });
    if (!p) return { error: "This product no longer exists" };
    const wanted = [...new Set(Array.from({ length: MAX_PAIRINGS }, (_, i) => str(fd, `pick${i}`)).filter(Boolean))];
    if (wanted.includes(id)) return { error: "A product can't be paired with itself" };
    const found = await db.product.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true, isCombo: true } });
    if (found.length !== wanted.length) return { error: "One of the chosen products no longer exists. Reload the page and try again." };
    const combo = found.find((f) => f.isCombo);
    if (combo) return { error: `${combo.name} is a combo, and combos aren't suggested. Choose a single product.` };
    const pairingsOnly = fd.get("pairingsOnly") === "on";
    const names = wanted.map((w) => found.find((f) => f.id === w)!.name);
    const before = p.pairings.map((x) => x.pairedProduct.name);
    await db.$transaction([
      db.productPairing.deleteMany({ where: { productId: id } }),
      db.productPairing.createMany({ data: wanted.map((pairedProductId, sort) => ({ productId: id, pairedProductId, sort })) }),
      db.product.update({ where: { id }, data: { pairingsOnly } }),
    ]);
    if (before.join("|") !== names.join("|") || p.pairingsOnly !== pairingsOnly) {
      await logActivity(u.phone, "products", "changed “goes well with” picks", {
        target: p.name,
        targetId: id,
        detail: `${names.length ? names.join(", ") : "none"}${pairingsOnly ? " (only these)" : ""}${before.length ? `; was ${before.join(", ")}` : ""}`,
      });
    }
    revalidateTag(RECS_TAG);
    revalidatePath(`/admin/products/${id}`);
    revalidateStore(p.slug);
    return done("Saved. The store shows the new picks right away.");
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Coupons ---------- */

const IST_START = "T00:00:00+05:30";
const IST_END = "T23:59:59+05:30";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDate(v: string, suffix: string, label: string) {
  if (!v) return null;
  const d = new Date(v + suffix);
  if (!DATE_RE.test(v) || isNaN(+d)) throw new UserError(`${label} isn't a valid date`);
  return d;
}

/** Validates the editable coupon fields (everything except code and type). */
function couponFields(fd: FormData, type: "PERCENT" | "FLAT", usedCount = 0) {
  const rawValue = str(fd, "value");
  const value = type === "FLAT" ? paise(rawValue) : Number(rawValue);
  if (!rawValue || !(value > 0)) throw new UserError(type === "FLAT" ? "Enter the rupee amount off (more than ₹0)" : "Enter the percent off (1 to 90)");
  if (type === "PERCENT" && (!Number.isInteger(value) || value > 90)) throw new UserError("Percent off must be a whole number from 1 to 90");
  const minOrderPaise = paise(fd.get("minOrder"));
  if (type === "FLAT" && minOrderPaise > 0 && value >= minOrderPaise) throw new UserError("A flat discount must be less than the minimum order value");
  const maxRaw = str(fd, "maxDiscount");
  const maxDiscountPaise = maxRaw ? paise(maxRaw) : null;
  if (maxDiscountPaise !== null && maxDiscountPaise <= 0) throw new UserError("Max discount must be more than ₹0, or left blank for no cap");
  const limitRaw = str(fd, "usageLimit");
  const usageLimit = limitRaw ? Number(limitRaw) : null;
  if (usageLimit !== null && (!Number.isInteger(usageLimit) || usageLimit < 1)) throw new UserError("Usage limit must be a whole number of 1 or more, or left blank for unlimited");
  if (usageLimit !== null && usageLimit < usedCount) throw new UserError(`This coupon has already been used ${usedCount} times, so the limit can't be lower than that`);
  const startsAt = parseDate(str(fd, "startsAt"), IST_START, "Start date");
  const endsAt = parseDate(str(fd, "endsAt"), IST_END, "End date");
  if (startsAt && endsAt && endsAt < startsAt) throw new UserError("The end date must be on or after the start date");
  const description = str(fd, "description");
  if (description.length > 120) throw new UserError("Keep the description under 120 characters");
  return { value, minOrderPaise, maxDiscountPaise: type === "PERCENT" ? maxDiscountPaise : null, usageLimit, startsAt, endsAt, description };
}

const offer = (type: string, value: number) => (type === "PERCENT" ? `${value}% off` : `₹${value / 100} off`);

export async function createCouponWithDates(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("coupons");
    const code = str(fd, "code").toUpperCase();
    if (!/^[A-Z0-9]{3,20}$/.test(code)) return { error: "Coupon code must be 3 to 20 letters or numbers, with no spaces" };
    const type = str(fd, "type") === "FLAT" ? "FLAT" : "PERCENT";
    const f = couponFields(fd, type);
    if (f.endsAt && f.endsAt < new Date()) return { error: "The end date is already in the past" };
    if (await db.coupon.findUnique({ where: { code } })) return { error: `A coupon called ${code} already exists` };
    const c = await db.coupon.create({ data: { code, type, ...f, description: f.description || code } });
    await logActivity(u.phone, "coupons", "created coupon", { target: code, targetId: c.id, detail: offer(type, f.value) });
    revalidatePath("/admin/coupons");
    return done(`Created ${code}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function updateCoupon(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("coupons");
    const id = str(fd, "id");
    const c = await db.coupon.findUnique({ where: { id } });
    if (!c) return { error: "This coupon no longer exists" };
    const f = couponFields(fd, c.type === "FLAT" ? "FLAT" : "PERCENT", c.usedCount);
    await db.coupon.update({ where: { id }, data: { ...f, description: f.description || c.code } });
    await logActivity(u.phone, "coupons", "updated coupon", { target: c.code, targetId: id, detail: offer(c.type, f.value) });
    revalidatePath("/admin/coupons");
    return done("Saved.");
  } catch (e) {
    return fail(e);
  }
}

export async function toggleCouponActive(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("coupons");
    const id = str(fd, "id");
    const c = await db.coupon.findUnique({ where: { id } });
    if (!c) return { error: "This coupon no longer exists" };
    await db.coupon.update({ where: { id }, data: { isActive: !c.isActive } });
    await logActivity(u.phone, "coupons", c.isActive ? "turned coupon off" : "turned coupon on", { target: c.code, targetId: id });
    revalidatePath("/admin/coupons");
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCoupon(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard("coupons");
    const id = str(fd, "id");
    const c = await db.coupon.findUnique({ where: { id }, include: { affiliate: { select: { name: true } } } });
    if (!c) return { error: "This coupon no longer exists" };
    if (c.affiliate) return { error: `${c.code} is ${c.affiliate.name}'s affiliate code. Turn it off under Customers → Affiliates instead.` };
    if (c.usedCount > 0) {
      if (c.isActive) await db.coupon.update({ where: { id }, data: { isActive: false } });
      await logActivity(u.phone, "coupons", "turned coupon off", { target: c.code, targetId: id, detail: "delete requested, but it has been used" });
      revalidatePath("/admin/coupons");
      return { error: `${c.code} has been used ${c.usedCount} time${c.usedCount === 1 ? "" : "s"}, so it was turned off instead of deleted (orders still refer to it).` };
    }
    await db.coupon.delete({ where: { id } });
    await logActivity(u.phone, "coupons", "deleted coupon", { target: c.code, targetId: id });
    revalidatePath("/admin/coupons");
    return done(`Deleted ${c.code}.`);
  } catch (e) {
    return fail(e);
  }
}
