"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { OFFER_TYPES, APPLIES_TO, describeOffer, type OfferType } from "@/lib/marketing/offerText";

/** Result shape shown inline by ActionForm. */
type Result = { error?: string; ok?: boolean; message?: string; at?: number } | undefined;

class UserError extends Error {}

async function guard() {
  const u = await requireStaff("coupons");
  if (!u) throw new UserError("You don't have access to this area");
  if (u.mustChangePassword) throw new UserError("Set your own password first");
  return u;
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const rupeesToPaise = (v: string) => Math.round(Number(v.replace(/[^\d.]/g, "")) * 100);
const done = (message?: string): Result => ({ ok: true, message, at: Date.now() });
const fail = (e: unknown): Result => {
  if (e instanceof UserError) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong. Please try again." };
};

const TIER_KEYS = ["MEMBER", "SILVER", "GOLD", "PLATINUM"];
const IST_START = "T00:00:00+05:30";
const IST_END = "T23:59:59+05:30";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function parseDate(v: string, suffix: string, label: string) {
  if (!v) return null;
  const d = new Date(v + suffix);
  if (!DATE_RE.test(v) || isNaN(+d)) throw new UserError(`${label} isn't a valid date`);
  return d;
}

const appliesToRaw = (fd: FormData) => String(fd.get("appliesTo") ?? "").trim() || "ALL";

function revalidateAll(id?: string) {
  revalidatePath("/admin/offers");
  if (id) revalidatePath(`/admin/offers/${id}`);
  // Product cards show offer ribbons.
  revalidatePath("/");
  revalidatePath("/c/[slug]", "page");
  revalidatePath("/p/[slug]", "page");
}

/** Validates the offer form. Throws UserError with a plain message. */
async function readOffer(fd: FormData, usedCount = 0) {
  const name = str(fd, "name");
  const label = str(fd, "label");
  if (name.length < 2 || name.length > 80) throw new UserError("Internal name must be 2 to 80 characters");
  if (label.length < 2 || label.length > 80) throw new UserError("Customer label must be 2 to 80 characters (e.g. “Buy 2 Get 1 Free on noodles”)");
  const type = str(fd, "type") as OfferType;
  if (!OFFER_TYPES.includes(type)) throw new UserError("Choose an offer type");

  let value = 0;
  let maxDiscountPaise: number | null = null;
  if (type === "PRODUCT_PERCENT" || type === "CART_PERCENT") {
    value = Number(str(fd, "value"));
    if (!Number.isInteger(value) || value < 1 || value > 90) throw new UserError("Percent off must be a whole number from 1 to 90");
    const maxRaw = str(fd, "maxDiscount");
    if (maxRaw) {
      maxDiscountPaise = rupeesToPaise(maxRaw);
      if (!(maxDiscountPaise > 0)) throw new UserError("Max discount must be more than ₹0, or left blank for no cap");
    }
  } else if (type === "CART_FLAT") {
    value = rupeesToPaise(str(fd, "value"));
    if (!(value > 0)) throw new UserError("Enter the rupee amount off (more than ₹0)");
  } else if (type === "BUNDLE_PRICE") {
    value = rupeesToPaise(str(fd, "value"));
    if (!(value > 0)) throw new UserError("Enter the price for the set (more than ₹0)");
  }
  const minCartPaise = str(fd, "minCart") ? rupeesToPaise(str(fd, "minCart")) : 0;
  if (!Number.isFinite(minCartPaise) || minCartPaise < 0) throw new UserError("Minimum cart value must be ₹0 or more");
  if (type === "CART_FLAT" && minCartPaise > 0 && value >= minCartPaise) throw new UserError("A flat discount must be less than the minimum cart value");
  if (type === "FREE_GIFT" && minCartPaise <= 0) throw new UserError("Set a minimum cart value for a free gift");

  let buyQty = 0, getQty = 0;
  if (type === "BUNDLE_PRICE") {
    buyQty = Number(str(fd, "buyQty"));
    if (!Number.isInteger(buyQty) || buyQty < 2 || buyQty > 20) throw new UserError("Units in the set must be a whole number from 2 to 20");
    if (appliesToRaw(fd) === "ALL") throw new UserError("Choose the categories, products or pack sizes in the deal (a fixed-price set needs a range)");
  }
  if (type === "BUY_X_GET_Y") {
    buyQty = Number(str(fd, "buyQty"));
    getQty = Number(str(fd, "getQty"));
    if (!Number.isInteger(buyQty) || buyQty < 1 || buyQty > 20) throw new UserError("“Buy” quantity must be a whole number from 1 to 20");
    if (!Number.isInteger(getQty) || getQty < 1 || getQty > 20) throw new UserError("“Get free” quantity must be a whole number from 1 to 20");
  }

  const appliesTo = str(fd, "appliesTo") || "ALL";
  if (!(APPLIES_TO as readonly string[]).includes(appliesTo)) throw new UserError("Choose what the offer applies to");
  const targets = [...new Set(fd.getAll("targetIds").map((v) => String(v).trim()).filter(Boolean))].slice(0, 200);
  if (appliesTo !== "ALL") {
    if (!targets.length) throw new UserError(`Pick at least one ${appliesTo === "CATEGORY" ? "category" : appliesTo === "PRODUCT" ? "product" : "pack size"}`);
    const found =
      appliesTo === "CATEGORY" ? await db.category.count({ where: { id: { in: targets } } })
      : appliesTo === "PRODUCT" ? await db.product.count({ where: { id: { in: targets } } })
      : await db.variant.count({ where: { id: { in: targets } } });
    if (found !== targets.length) throw new UserError("Some of the chosen items no longer exist. Reload the page and try again.");
  }

  let giftVariantId: string | null = null;
  if (type === "FREE_GIFT") {
    giftVariantId = str(fd, "giftVariantId") || null;
    if (!giftVariantId || !(await db.variant.findUnique({ where: { id: giftVariantId }, select: { id: true } }))) throw new UserError("Choose the pack to give free");
  }

  const tiers = fd.getAll("tiers").map(String).filter((t) => TIER_KEYS.includes(t));
  if (!tiers.length) throw new UserError("Tick at least one loyalty tier (tick all four for everyone)");
  const priority = str(fd, "priority") ? Number(str(fd, "priority")) : 0;
  if (!Number.isInteger(priority) || priority < -100 || priority > 100) throw new UserError("Priority must be a whole number from -100 to 100");
  const limitRaw = str(fd, "usageLimit");
  const usageLimit = limitRaw ? Number(limitRaw) : null;
  if (usageLimit !== null && (!Number.isInteger(usageLimit) || usageLimit < 1)) throw new UserError("Usage limit must be a whole number of 1 or more, or left blank for unlimited");
  if (usageLimit !== null && usageLimit < usedCount) throw new UserError(`This offer has already been used ${usedCount} times, so the limit can't be lower than that`);
  const startsAt = parseDate(str(fd, "startsAt"), IST_START, "Start date");
  const endsAt = parseDate(str(fd, "endsAt"), IST_END, "End date");
  if (startsAt && endsAt && endsAt < startsAt) throw new UserError("The end date must be on or after the start date");
  const showCountdown = fd.get("showCountdown") === "on";
  if (showCountdown && !endsAt) throw new UserError("A countdown needs an end date: set “Ends on”, or untick “Show countdown”");

  return {
    name, label, type, value, maxDiscountPaise, minCartPaise, appliesTo, targetIds: appliesTo === "ALL" ? "" : targets.join(","),
    buyQty, getQty, giftVariantId,
    // All four tiers ticked means everyone.
    tiers: tiers.length === TIER_KEYS.length ? "" : tiers.join(","),
    priority, usageLimit, startsAt, endsAt,
    stackWithCoupon: fd.get("stackWithCoupon") === "on",
    firstOrderOnly: fd.get("firstOrderOnly") === "on",
    isActive: fd.get("isActive") === "on",
    showCountdown,
  };
}

export async function saveOffer(_prev: Result, fd: FormData): Promise<Result> {
  let createdId: string | null = null;
  try {
    const u = await guard();
    const id = str(fd, "id");
    if (id) {
      const before = await db.offer.findUnique({ where: { id } });
      if (!before) return { error: "This offer no longer exists" };
      const data = await readOffer(fd, before.usedCount);
      await db.offer.update({ where: { id }, data });
      await logActivity(u.phone, "coupons", "updated offer", { target: data.name, targetId: id, detail: describeOffer(data) });
      revalidateAll(id);
      return done("Saved.");
    }
    const data = await readOffer(fd);
    if (data.endsAt && data.endsAt < new Date()) return { error: "The end date is already in the past" };
    const o = await db.offer.create({ data });
    await logActivity(u.phone, "coupons", "created offer", { target: o.name, targetId: o.id, detail: describeOffer(data) });
    revalidateAll(o.id);
    createdId = o.id;
  } catch (e) {
    return fail(e);
  }
  redirect(`/admin/offers/${createdId}?created=1`);
}

export async function toggleOffer(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const o = await db.offer.findUnique({ where: { id } });
    if (!o) return { error: "This offer no longer exists" };
    await db.offer.update({ where: { id }, data: { isActive: !o.isActive } });
    await logActivity(u.phone, "coupons", o.isActive ? "turned offer off" : "turned offer on", { target: o.name, targetId: id });
    revalidateAll(id);
    return done(o.isActive ? "Turned off." : "Turned on.");
  } catch (e) {
    return fail(e);
  }
}

export async function duplicateOffer(_prev: Result, fd: FormData): Promise<Result> {
  let newId: string | null = null;
  try {
    const u = await guard();
    const id = str(fd, "id");
    const o = await db.offer.findUnique({ where: { id } });
    if (!o) return { error: "This offer no longer exists" };
     
    const { id: _id, createdAt: _c, updatedAt: _u, usedCount: _n, ...rest } = o;
    const copy = await db.offer.create({ data: { ...rest, name: `Copy of ${o.name}`.slice(0, 80), isActive: false, usedCount: 0 } });
    await logActivity(u.phone, "coupons", "duplicated offer", { target: copy.name, targetId: copy.id, detail: `from ${o.name}` });
    revalidateAll();
    newId = copy.id;
  } catch (e) {
    return fail(e);
  }
  redirect(`/admin/offers/${newId}?copied=1`);
}

/** Orders that used this offer (any status), by scanning the JSON column. */
async function ordersUsing(id: string) {
  return db.order.count({ where: { offersApplied: { contains: `"id":"${id}"` } } });
}

export async function deleteOffer(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const o = await db.offer.findUnique({ where: { id } });
    if (!o) return { error: "This offer no longer exists" };
    const used = Math.max(o.usedCount, await ordersUsing(id));
    if (used > 0) {
      if (o.isActive) await db.offer.update({ where: { id }, data: { isActive: false } });
      await logActivity(u.phone, "coupons", "turned offer off", { target: o.name, targetId: id, detail: "delete requested, but it has been used" });
      revalidateAll(id);
      return { error: `${o.name} is on ${used} order${used === 1 ? "" : "s"}, so it was turned off instead of deleted (orders still refer to it).` };
    }
    await db.offer.delete({ where: { id } });
    await logActivity(u.phone, "coupons", "deleted offer", { target: o.name, targetId: id });
    revalidateAll();
  } catch (e) {
    return fail(e);
  }
  redirect("/admin/offers?deleted=1");
}
