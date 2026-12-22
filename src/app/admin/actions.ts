"use server";

import { chosenWarehouse } from "@/lib/inventory/warehouses";
import { creditRestOnRefunded } from "@/lib/finance/creditNotes";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { requireStaff, normalisePhone } from "@/lib/auth/auth";
import { changeOrderStatus, recordB2BPayment } from "@/lib/orders/orders";
import { CANCEL_REASON_LABEL, isCancelReason } from "@/lib/orders/orderSelfServiceRules";
import { isTier, TIERS } from "@/lib/b2b/b2b";
import { lookupGstin } from "@/lib/finance/gstinLookup";
import { NO_ORDER_WORK, canDecideB2B, canWorkOrders } from "@/lib/orders/refundLimits";
import { notify } from "@/lib/messaging/notify";
import { siteUrl } from "@/lib/core/site";
import { shipOrder } from "@/lib/shipping/courier/ship";
import { LocalDeliveryError, sendOutForDelivery } from "@/lib/shipping/localDelivery";
import { istParts } from "@/lib/shipping/localSlots";
import { courierErrorMessage } from "@/lib/shipping/courier/types";
import { DEFAULT_SETTINGS, getSettings } from "@/lib/core/settings";
import { checkSetting, checkSettingPairs, type SettingKey } from "@/lib/core/settingRules";
import { logActivity } from "@/lib/core/audit";
import { fromIstInput, istShort } from "@/lib/core/ist";
import { needsApproval, submitChange } from "@/lib/catalog/productApproval";
import { PRODUCT_FIELDS, VARIANT_FIELDS, changeSummary, reviveChanges, splitProductSave, splitVariantSave } from "@/lib/catalog/productApprovalRules";

async function guard(area: string) {
  const u = await requireStaff(area);
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

const paise = (v: FormDataEntryValue | null) => Math.round(Number(String(v ?? "0").replace(/[^\d.]/g, "")) * 100);

/* ---------- Orders ---------- */

export async function updateOrderStatus(fd: FormData) {
  const u = await guard("orders");
  if (!canWorkOrders(u.role)) throw new Error(NO_ORDER_WORK);
  const id = String(fd.get("id"));
  const to = String(fd.get("to"));
  const note = String(fd.get("note") ?? "").trim() || undefined;
  const mode = to === "SHIPPED" ? (await db.order.findUnique({ where: { id }, select: { deliveryMode: true } }))?.deliveryMode : null;
  if (to === "SHIPPED" && mode === "LOCAL") {
    // Our own riders: no courier, no AWB. Needs a rider; sends the customer the delivery code.
    try {
      await sendOutForDelivery(id, u.phone);
    } catch (e) {
      const order = await db.order.findUnique({ where: { id }, select: { status: true, number: true } });
      if (!order || !(e instanceof LocalDeliveryError)) throw e;
      await db.orderEvent.create({ data: { orderId: id, status: order.status, actor: u.phone, note: `Could not send out for delivery: ${e.message}` } });
      revalidatePath(`/admin/orders/${id}`);
      return;
    }
  } else if (to === "SHIPPED") {
    // Books the courier (unless courier + AWB were typed in) and stores provider, shipment id,
    // tracking link and shipped time. Cancels the booking again if the status change fails.
    const courier = String(fd.get("courier") ?? "").trim();
    const awb = String(fd.get("awb") ?? "").trim();
    try {
      await shipOrder(id, u.phone, { note, ...(courier && awb ? { courier, awb } : {}) });
    } catch (e) {
      // Don't crash the page on a courier failure: record it in the order history instead.
      const order = await db.order.findUnique({ where: { id }, select: { status: true, number: true } });
      if (!order) throw e;
      const msg = courierErrorMessage(e);
      await db.orderEvent.create({ data: { orderId: id, status: order.status, actor: u.phone, note: `Could not ship: ${msg}` } });
      await logActivity(u.phone, "orders", "courier booking failed", { target: order.number, targetId: id, detail: msg });
      revalidatePath(`/admin/orders/${id}`);
      return;
    }
  } else {
    const before = to === "REFUNDED" ? await db.order.findUnique({ where: { id }, select: { status: true } }) : null;
    const reason = String(fd.get("cancelReason") ?? "");
    await changeOrderStatus(id, to, u.phone, {
      note: to === "CANCELLED" && isCancelReason(reason) ? [CANCEL_REASON_LABEL[reason], note].filter(Boolean).join(" · ") : note,
      ...(to === "CANCELLED" ? { cancel: { by: "STAFF" as const, reason: isCancelReason(reason) ? reason : null, note: note ?? null } } : {}),
    });
    // A local (own rider) order marked delivered by hand: note it as staff-marked proof (no code, no photo, no cash record).
    if (to === "DELIVERED" && mode === null) {
      const lo = await db.order.findUnique({ where: { id }, select: { deliveryMode: true, riderId: true } });
      if (lo?.deliveryMode === "LOCAL") {
        await db.order.update({ where: { id }, data: { deliveredAt: new Date(), deliveryOtp: null, needsReschedule: false } });
        await db.deliveryAttempt.create({ data: { orderId: id, riderId: lo.riderId ?? u.id, outcome: "DELIVERED", method: "STAFF", note: `Marked delivered by staff (${u.phone})${note ? `: ${note}` : ""}`.slice(0, 300), dayIst: istParts(new Date()).ymd } });
      }
    }
    // Marked refunded by hand: a GST credit note for whatever the invoice still has open (none if already credited).
    if (before) {
      const cn = await creditRestOnRefunded(id, before.status, u.phone).catch((e) => { console.error("credit note on refund failed", e); return null; });
      if (cn) await db.orderEvent.create({ data: { orderId: id, status: to, actor: u.phone, note: `GST credit note ${cn.number} issued for ₹${(cn.totalPaise / 100).toFixed(2)}` } });
    }
  }
  const o = await db.order.findUnique({ where: { id }, select: { number: true } });
  await logActivity(u.phone, "orders", `marked order ${to.toLowerCase().replace(/_/g, " ")}`, { target: o?.number, targetId: id, detail: note });
  revalidatePath(`/admin/orders/${id}`);
  revalidatePath("/admin/orders");
}

export async function addOrderNote(fd: FormData) {
  const u = await guard("orders");
  const id = String(fd.get("id"));
  const note = String(fd.get("note") ?? "").trim();
  if (!note) return;
  const order = await db.order.findUniqueOrThrow({ where: { id } });
  await db.orderEvent.create({ data: { orderId: id, status: order.status, note, actor: u.phone } });
  revalidatePath(`/admin/orders/${id}`);
}

/* ---------- Products ---------- */

const productSchema = z.object({
  name: z.string().trim().min(2),
  slug: z.string().trim().regex(/^[a-z0-9-]+$/, "Slug can only use lowercase letters, numbers and hyphens"),
  categoryId: z.string().min(1),
  shortDesc: z.string().trim().min(5),
  description: z.string().trim().min(5),
  ingredients: z.string().trim().min(3),
  allergens: z.string().trim().optional(),
  howToCook: z.string().trim().optional(),
  storage: z.string().trim().optional(),
  milletType: z.string().trim().optional(),
  tags: z.string().trim().optional(),
  hsnCode: z.string().trim().regex(/^\d{4,8}$/, "HSN must be 4–8 digits"),
  gstRatePct: z.coerce.number().int().refine((n) => [0, 5, 12, 18, 28].includes(n), "GST rate must be 0, 5, 12, 18 or 28"),
  shelfLifeDays: z.coerce.number().int().min(1).max(1095),
  countryOfOrigin: z.string().trim().min(2, "Enter the country of origin").max(60).default("India"),
  // Documents for business buyers: https links (e.g. a PDF in your cloud drive).
  specSheetUrl: z.string().trim().url("Spec sheet must be a full https:// link").startsWith("https://", "Spec sheet must be a full https:// link").optional().or(z.literal("")),
  labReportUrl: z.string().trim().url("Lab report must be a full https:// link").startsWith("https://", "Lab report must be a full https:// link").optional().or(z.literal("")),
  imageColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  // A full https address, or a photo uploaded through the admin (stored as a site path).
  imageUrl: z.string().trim().url().or(z.string().regex(/^\/api\/media\/(products|library)\/[a-f0-9]{32}\.(jpg|png|webp)$/)).optional().or(z.literal("")),
  seoTitle: z.string().trim().optional(),
  seoDesc: z.string().trim().optional(),
  // Scheduled publishing, entered as IST datetime-local ("YYYY-MM-DDTHH:mm"); empty = no limit.
  publishAt: z.string().optional().transform((v, ctx) => {
    const d = fromIstInput(v ?? "");
    if (d === undefined) ctx.addIssue({ code: "custom", message: "“Go live on” isn’t a valid date and time" });
    return d ?? null;
  }),
  unpublishAt: z.string().optional().transform((v, ctx) => {
    const d = fromIstInput(v ?? "");
    if (d === undefined) ctx.addIssue({ code: "custom", message: "“Hide on” isn’t a valid date and time" });
    return d ?? null;
  }),
}).refine((d) => !d.publishAt || !d.unpublishAt || d.unpublishAt > d.publishAt, { message: "“Hide on” must be after “Go live on”", path: ["unpublishAt"] });

export async function saveProduct(_prev: { error?: string } | undefined, fd: FormData) {
  const u = await guard("products");
  const id = String(fd.get("id") ?? "");
  const raw = Object.fromEntries(fd.entries());
  const parsed = productSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Please check the form" };

  const labels = fd.getAll("nutLabel").map(String);
  const values = fd.getAll("nutValue").map(String);
  const nutrition = JSON.stringify(labels.map((l, i) => ({ label: l.trim(), value: (values[i] ?? "").trim() })).filter((n) => n.label));

  const data = {
    ...parsed.data,
    allergens: parsed.data.allergens || null,
    howToCook: parsed.data.howToCook || null,
    storage: parsed.data.storage || null,
    milletType: parsed.data.milletType || null,
    tags: (parsed.data.tags ?? "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).join(","),
    imageUrl: parsed.data.imageUrl || null,
    specSheetUrl: parsed.data.specSheetUrl || null,
    labReportUrl: parsed.data.labReportUrl || null,
    seoTitle: parsed.data.seoTitle || null,
    seoDesc: parsed.data.seoDesc || null,
    nutrition,
    isActive: fd.get("isActive") === "on",
    isBestSeller: fd.get("isBestSeller") === "on",
    isCombo: fd.get("isCombo") === "on",
    isVeg: fd.get("isVeg") === "on",
  };

  const clash = await db.product.findFirst({ where: { slug: data.slug, NOT: id ? { id } : undefined } });
  if (clash) return { error: "Another product already uses this slug" };

  // Product approval: a manager's changes to a live product (or making one live) wait for an admin.
  if (await needsApproval(u)) {
    if (id) {
      const current = await db.product.findUnique({ where: { id } });
      if (!current) return { error: "This product no longer exists" };
      const { now, held } = splitProductSave(current, data);
      if (Object.keys(now).length) await db.product.update({ where: { id }, data: reviveChanges(now) });
      if (held) await submitChange({ productId: id, changes: held.changes, before: held.before, actor: u.phone });
      await logActivity(u.phone, "products", held ? "asked to change product" : "updated product", { target: current.name, targetId: id, ...(held ? { detail: `Waiting for approval: ${changeSummary(held.changes, held.before, PRODUCT_FIELDS)}` } : {}) });
      revalidatePath("/admin/products");
      revalidatePath(`/admin/products/${id}`);
      revalidatePath(`/p/${current.slug}`);
      return { error: undefined, ok: true, message: held ? "Sent for approval. The store keeps showing the current version until an admin approves it." : "Saved." };
    }
    if (data.isActive) {
      const created = await db.product.create({ data: { ...data, isActive: false } });
      await submitChange({ productId: created.id, changes: { isActive: true }, before: { isActive: false }, actor: u.phone });
      await logActivity(u.phone, "products", "added product", { target: created.name, targetId: created.id, detail: "Hidden until an admin approves it going live" });
      revalidatePath("/admin/products");
      redirect(`/admin/products/${created.id}`);
    }
  }

  const saved = id ? await db.product.update({ where: { id }, data }) : await db.product.create({ data });
  const schedule = [data.publishAt && `goes live ${istShort(data.publishAt)} IST`, data.unpublishAt && `hidden from ${istShort(data.unpublishAt)} IST`].filter(Boolean).join(", ");
  await logActivity(u.phone, "products", id ? "updated product" : "added product", { target: saved.name, targetId: saved.id, ...(schedule ? { detail: `Schedule: ${schedule}` } : {}) });
  revalidatePath("/admin/products");
  revalidatePath(`/p/${saved.slug}`);
  if (!id) redirect(`/admin/products/${saved.id}`);
  return { error: undefined, ok: true };
}

/** Admin → product → "Pack sizes & prices". Returns a message for the form instead of throwing, so a
 *  mistake (price above MRP, a SKU already used) shows next to the row instead of an error page. */
export async function saveVariant(_prev: unknown, fd: FormData): Promise<{ error?: string; ok?: boolean; message?: string; at?: number }> {
  const u = await guard("products");
  const productId = String(fd.get("productId"));
  const id = String(fd.get("id") ?? "");
  const data = {
    label: String(fd.get("label")).trim(),
    sku: String(fd.get("sku")).trim().toUpperCase(),
    netGrams: Number(fd.get("netGrams")),
    weightGrams: Number(fd.get("weightGrams")),
    mrpPaise: paise(fd.get("mrp")),
    pricePaise: paise(fd.get("price")),
    isActive: fd.get("isActive") === "on",
  };
  if (!data.label) return { error: "Enter a label for this pack size, e.g. “Pack of 1 – 200 g”." };
  if (!data.sku) return { error: "Enter a SKU (the product code printed on the barcode)." };
  if (!(data.netGrams > 0) || !(data.weightGrams > 0)) return { error: "Enter the net weight and the shipping weight in grams." };
  if (data.pricePaise <= 0) return { error: "Enter a selling price above ₹0." };
  if (data.mrpPaise < data.pricePaise) return { error: `The price (₹${data.pricePaise / 100}) can't be more than the MRP (₹${data.mrpPaise / 100}). Lower the price or correct the MRP.` };
  const clash = await db.variant.findUnique({ where: { sku: data.sku }, select: { id: true, product: { select: { name: true } } } });
  if (clash && clash.id !== id) return { error: `SKU ${data.sku} is already used by “${clash.product.name}”. Each pack size needs its own SKU.` };
  if (await needsApproval(u)) {
    const product = await db.product.findUnique({ where: { id: productId }, select: { isActive: true } });
    if (!product) return { error: "This product no longer exists. Reload the page." };
    const current = id ? await db.variant.findUnique({ where: { id } }) : null;
    if (id && !current) return { error: "This pack size no longer exists. Reload the page." };
    const { now, held } = current
      ? splitVariantSave(product.isActive, current, data)
      : product.isActive && data.isActive
        ? { now: { ...data, isActive: false }, held: { changes: { isActive: true }, before: { isActive: false } } }
        : { now: data, held: null };
    const vid = current ? (Object.keys(now).length ? (await db.variant.update({ where: { id }, data: now })).id : id) : (await db.variant.create({ data: { ...(now as typeof data), productId } })).id;
    if (held) {
      await submitChange({ productId, variantId: vid, changes: held.changes, before: held.before, actor: u.phone });
      await logActivity(u.phone, "products", "asked to change pack size", { target: `${data.sku} · ${data.label}`, targetId: productId, detail: `Waiting for approval: ${changeSummary(held.changes, held.before, VARIANT_FIELDS)}` });
    } else {
      await logActivity(u.phone, "products", id ? "updated pack size" : "added pack size", { target: `${data.sku} · ${data.label}`, targetId: productId, detail: `₹${data.pricePaise / 100} (MRP ₹${data.mrpPaise / 100})` });
    }
    revalidatePath(`/admin/products/${productId}`);
    return { ok: true, at: Date.now(), message: held ? "Saved. The change waits for approval." : "Saved." };
  }
  if (id) await db.variant.update({ where: { id }, data });
  else await db.variant.create({ data: { ...data, productId } });
  await logActivity(u.phone, "products", id ? "updated pack size" : "added pack size", { target: `${data.sku} · ${data.label}`, targetId: productId, detail: `₹${data.pricePaise / 100} (MRP ₹${data.mrpPaise / 100})` });
  revalidatePath(`/admin/products/${productId}`);
  return { ok: true, at: Date.now(), message: id ? "Saved." : "Pack size added." };
}

/* ---------- Inventory ---------- */

export async function addBatch(_prev: { error?: string; ok?: string } | undefined, fd: FormData): Promise<{ error?: string; ok?: string }> {
  const u = await guard("inventory");
  const variantId = String(fd.get("variantId"));
  const qty = Number(fd.get("qty"));
  const mfg = new Date(String(fd.get("mfgDate")));
  const exp = new Date(String(fd.get("expiryDate")));
  const batchNo = String(fd.get("batchNo") ?? "").trim().toUpperCase();
  const costRaw = String(fd.get("cost") ?? "").trim();
  const costPaise = costRaw ? paise(costRaw) : null;
  if (!batchNo) return { error: "Enter the batch number printed on the pack" };
  if (!Number.isInteger(qty) || qty <= 0) return { error: "Quantity must be a whole number above zero" };
  if (isNaN(+mfg) || isNaN(+exp)) return { error: "Enter both the manufacture and expiry dates" };
  if (exp <= mfg) return { error: "Expiry date must be after the manufacture date" };
  if (costPaise !== null && !(costPaise > 0)) return { error: "Cost per unit must be more than ₹0, or leave it empty" };
  const variant = await db.variant.findUnique({ where: { id: variantId }, select: { sku: true } });
  if (!variant) return { error: "That pack size no longer exists" };
  let warehouseId: string;
  try { warehouseId = await chosenWarehouse(fd); } catch (e) { return { error: (e as Error).message }; }
  if (await db.batch.findFirst({ where: { variantId, batchNo, warehouseId } })) {
    return { error: `Batch ${batchNo} is already recorded for this pack size in that warehouse. Use a different batch number or adjust the existing batch.` };
  }
  await db.$transaction(async (tx) => {
    const b = await tx.batch.create({ data: { variantId, batchNo, mfgDate: mfg, expiryDate: exp, qtyReceived: qty, qtyOnHand: qty, costPaise, warehouseId } });
    await tx.stockMovement.create({ data: { batchId: b.id, qty, reason: "RECEIVE", actor: u.phone, note: costPaise ? `Cost ₹${(costPaise / 100).toFixed(2)} per unit` : null } });
  });
  void import("@/lib/catalog/backInStock").then((m) => m.kickBackInStock([variantId])); // tell shoppers waiting for this pack
  await logActivity(u.phone, "inventory", "received batch", { target: batchNo, detail: `${qty} units of ${variant.sku}${costPaise ? ` at ₹${(costPaise / 100).toFixed(2)}/unit` : ""}` });
  revalidatePath("/admin/inventory");
  return { ok: `Batch ${batchNo} received: ${qty} units` };
}

/** Why stock was corrected by hand, and the ledger reason it is recorded under. */
const ADJUST_REASONS: Record<string, { reason: string; label: string; reduceOnly?: boolean }> = {
  COUNT: { reason: "ADJUST", label: "Count correction" },
  DAMAGE: { reason: "DAMAGE", label: "Damaged", reduceOnly: true },
  EXPIRE: { reason: "EXPIRE", label: "Expired", reduceOnly: true },
  OTHER: { reason: "ADJUST", label: "Other" },
};

export async function adjustBatch(_prev: { error?: string; ok?: string } | undefined, fd: FormData): Promise<{ error?: string; ok?: string }> {
  const u = await guard("inventory");
  const id = String(fd.get("id"));
  const raw = String(fd.get("qtyOnHand") ?? "").trim();
  const qty = Number(raw);
  const why = ADJUST_REASONS[String(fd.get("reason") ?? "")];
  const note = String(fd.get("note") ?? "").trim().slice(0, 300);
  if (raw === "" || !Number.isInteger(qty) || qty < 0) return { error: "Stock on hand must be a whole number, zero or more" };
  if (!why) return { error: "Choose why the stock is changing" };
  if (fd.get("reason") === "OTHER" && !note) return { error: "Add a short note explaining the change" };
  let result: { error?: string; ok?: string } = {};
  let batchNo = "";
  let from = 0;
  await db.$transaction(async (tx) => {
    const before = await tx.batch.findUnique({ where: { id } });
    if (!before) { result = { error: "That batch no longer exists" }; return; }
    batchNo = before.batchNo;
    from = before.qtyOnHand;
    const delta = qty - before.qtyOnHand;
    if (delta === 0) { result = { ok: "No change — stock already matches" }; return; }
    if (before.recalledAt && delta > 0) { result = { error: "This batch is recalled. An admin must lift the recall before stock can be added back." }; return; }
    if (why.reduceOnly && delta > 0) { result = { error: `${why.label} stock can only reduce the count. Use "Count correction" to add units.` }; return; }
    await tx.batch.update({ where: { id }, data: { qtyOnHand: qty } });
    await tx.stockMovement.create({
      data: { batchId: id, qty: delta, reason: why.reason, actor: u.phone, note: [why.label, note].filter(Boolean).join(": ") },
    });
    result = { ok: `Updated: ${before.qtyOnHand} → ${qty} units` };
  });
  if (result.ok && from !== qty) {
    if (qty > from) void import("@/lib/catalog/backInStock").then((m) => m.kickBackInStock()); // tell shoppers waiting for restocks
    await logActivity(u.phone, "inventory", "adjusted stock", { target: batchNo, targetId: id, detail: `${from} → ${qty} units · ${why.label}${note ? `: ${note}` : ""}` });
    revalidatePath("/admin/inventory");
  }
  return result;
}

/* ---------- Reviews ---------- */

export async function moderateReview(fd: FormData) {
  const u = await guard("reviews");
  const id = String(fd.get("id"));
  const review = await db.review.findUniqueOrThrow({ where: { id }, include: { photos: true, product: true } });
  if (fd.get("op") === "delete") {
    await db.review.delete({ where: { id } });
    const { deleteImage } = await import("@/lib/content/uploads");
    await Promise.all(review.photos.map((p) => deleteImage(p.fileName)));
  } else if (fd.get("op") === "remove-photo") {
    const photoId = String(fd.get("photoId"));
    const photo = review.photos.find((p) => p.id === photoId);
    if (photo) {
      await db.reviewPhoto.delete({ where: { id: photo.id } });
      const { deleteImage } = await import("@/lib/content/uploads");
      await deleteImage(photo.fileName);
    }
  } else {
    await db.review.update({ where: { id }, data: { approved: true } });
    if (review.photos.length > 0 && !review.pointsAwarded) {
      const { getSettings } = await import("@/lib/core/settings");
      const { awardPoints } = await import("@/lib/marketing/loyalty");
      const s = await getSettings();
      if (s.reviewPhotoPoints > 0) {
        // Claim the bonus first, in one conditional update, so approving twice at once pays it only once.
        const claimed = await db.review.updateMany({ where: { id, pointsAwarded: false }, data: { pointsAwarded: true } });
        if (claimed.count === 1) await awardPoints(review.userId, s.reviewPhotoPoints, "REVIEW", `Photo review of ${review.product.name}`);
      }
    }
  }
  const op = String(fd.get("op") ?? "approve");
  await logActivity(u.phone, "reviews", op === "delete" ? "deleted review" : op === "remove-photo" ? "removed review photo" : "approved review", { target: review.product.name, detail: `${review.rating}★` });
  revalidatePath("/admin/reviews");
  revalidatePath(`/p/${review.product.slug}`);
}

/* ---------- Settings ---------- */

export type SettingsResult = { errors?: string[]; message?: string; at?: number } | undefined;

/** Admin → Settings. Checks every value against its allowed range (src/lib/core/settingRules.ts) and saves nothing
 *  if any is wrong, listing all the problems at once; labels come from the form so messages use the words on screen. */
export async function saveSettings(_prev: SettingsResult, fd: FormData): Promise<SettingsResult> {
  const u = await guard("settings");
  const current = await getSettings();
  const next = { ...current };
  const errors: string[] = [];
  for (const key of Object.keys(DEFAULT_SETTINGS) as SettingKey[]) {
    const v = fd.get(key);
    if (v == null) continue; // not on the form
    const label = String(fd.get(`label:${key}`) ?? key);
    const r = checkSetting(key, label, String(v));
    if ("error" in r) errors.push(r.error);
    else next[key] = key.endsWith("Paise") ? Math.round(r.value * 100) : r.value;
  }
  if (!errors.length) errors.push(...checkSettingPairs(next));
  if (errors.length) return { errors, at: Date.now() };
  const changed = (Object.keys(next) as SettingKey[]).filter((k) => next[k] !== current[k]);
  for (const key of changed) {
    const value = String(next[key]);
    await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  }
  if (changed.length) await logActivity(u.phone, "settings", "changed store settings", { detail: changed.join(", ") });
  revalidatePath("/admin/settings");
  return { message: changed.length ? `Saved ${changed.length} change${changed.length === 1 ? "" : "s"}.` : "Nothing changed.", at: Date.now() };
}

/* ---------- B2B ---------- */

/** Admin → B2B account → "Check on GST portal": live lookup, saved on the account. */
export async function recheckBusinessGstin(fd: FormData) {
  const u = await guard("b2b");
  const id = String(fd.get("id"));
  const b = await db.businessAccount.findUniqueOrThrow({ where: { id }, select: { gstin: true, businessName: true } });
  const r = await lookupGstin(b.gstin);
  await logActivity(u.phone, "b2b", "checked GSTIN on GST portal", { target: b.businessName, targetId: id, detail: `${b.gstin}: ${r.result === "found" ? `${r.details.legalName} (${r.details.status})` : r.result}` });
  if (r.result === "found") {
    await db.businessAccount.update({ where: { id }, data: { gstLegalName: r.details.legalName, gstTradeName: r.details.tradeName, gstStatus: r.details.status, gstCheckedAt: new Date() } });
  } else if (r.result === "not-found") {
    await db.businessAccount.update({ where: { id }, data: { gstLegalName: null, gstTradeName: null, gstStatus: "NOT_FOUND", gstCheckedAt: new Date() } });
  }
  revalidatePath(`/admin/b2b/${id}`);
  redirect(`/admin/b2b/${id}?gst=${r.result}${r.result === "error" ? `&gstmsg=${encodeURIComponent(r.message.slice(0, 160))}` : ""}`);
}

export async function reviewBusiness(fd: FormData) {
  const u = await guard("b2b");
  if (!canDecideB2B(u.role)) throw new Error("Business accounts are approved by sales or a manager");
  const id = String(fd.get("id"));
  const decision = String(fd.get("decision"));
  if (!["approve", "reject", "suspend", "reactivate"].includes(decision)) throw new Error("Unknown decision");
  const note = String(fd.get("note") ?? "").trim() || null;
  const b = await db.businessAccount.findUniqueOrThrow({ where: { id }, include: { user: true } });
  if (decision === "approve") {
    const tier = String(fd.get("tier"));
    if (!isTier(tier)) throw new Error("Choose a price tier");
    await db.businessAccount.update({
      where: { id },
      data: {
        status: "APPROVED", tier, statusNote: note, approvedAt: new Date(), approvedBy: u.phone,
        creditLimitPaise: paise(fd.get("creditLimit")), creditDays: Math.max(0, Number(fd.get("creditDays")) || 0),
      },
    });
    await notify("WHATSAPP", b.user.phone, "b2b_approved", `Your Nutri Foodzee business account for ${b.businessName} is approved. Log in at ${siteUrl()}/b2b to see your prices.`);
  } else if (decision === "reject") {
    if (!note) throw new Error("Add a reason so the applicant knows what to fix");
    await db.businessAccount.update({ where: { id }, data: { status: "REJECTED", statusNote: note } });
    await notify("WHATSAPP", b.user.phone, "b2b_rejected", `We couldn't approve the business account for ${b.businessName}: ${note}`);
  } else if (decision === "suspend") {
    await db.businessAccount.update({ where: { id }, data: { status: "SUSPENDED", statusNote: note } });
    // Tell the business now, not when their next order fails.
    await notify("WHATSAPP", b.user.phone, "b2b_suspended", `Your Nutri Foodzee business account for ${b.businessName} is on hold${note ? `: ${note}` : ""}. Business prices and credit are paused. Please contact our sales team.`);
  } else if (decision === "reactivate") {
    // Only a suspended account is reactivated (a pending or rejected one goes through approval with terms).
    if (b.status !== "SUSPENDED") throw new Error("Only a suspended account can be reactivated");
    await db.businessAccount.update({ where: { id }, data: { status: "APPROVED", statusNote: null } });
    await notify("WHATSAPP", b.user.phone, "b2b_reactivated", `Your Nutri Foodzee business account for ${b.businessName} is active again. Log in at ${siteUrl()}/b2b to order at your business prices.`);
  }
  await logActivity(u.phone, "b2b", ({ approve: "approved", reject: "rejected", suspend: "suspended", reactivate: "reactivated" } as Record<string, string>)[decision] + " business account", { target: b.businessName, targetId: id, detail: note ?? undefined });
  revalidatePath(`/admin/b2b/${id}`);
  revalidatePath("/admin/b2b");
}

export async function updateBusinessTerms(fd: FormData) {
  const u = await guard("b2b");
  const id = String(fd.get("id"));
  const tier = String(fd.get("tier"));
  if (!isTier(tier)) throw new Error("Choose a price tier");
  const contactName = String(fd.get("salesContactName") ?? "").trim().slice(0, 60) || null;
  const rawPhone = String(fd.get("salesContactPhone") ?? "").trim();
  const contactPhone = rawPhone ? normalisePhone(rawPhone) : null;
  if (rawPhone && !contactPhone) throw new Error("Enter a valid 10-digit mobile number for the sales contact");
  await db.businessAccount.update({
    where: { id },
    data: {
      tier, creditLimitPaise: paise(fd.get("creditLimit")), creditDays: Math.max(0, Number(fd.get("creditDays")) || 0),
      salesNotes: String(fd.get("salesNotes") ?? "").trim() || null,
      salesContactName: contactName,
      salesContactPhone: contactPhone,
    },
  });
  await logActivity(u.phone, "b2b", "updated business terms", { targetId: id, detail: `tier ${tier}` });
  revalidatePath(`/admin/b2b/${id}`);
}

export async function recordPayment(fd: FormData) {
  const u = await guard("b2b");
  const orderId = String(fd.get("orderId"));
  const reference = String(fd.get("reference") ?? "").trim();
  if (!reference) throw new Error("Enter the UTR / cheque / transaction reference");
  await recordB2BPayment(
    orderId,
    { amountPaise: paise(fd.get("amount")), method: String(fd.get("method")), reference, receivedAt: new Date(String(fd.get("receivedAt")) + "T12:00:00+05:30") },
    u.phone,
  );
  await logActivity(u.phone, "orders", "recorded payment", { targetId: orderId, detail: reference });
  revalidatePath(`/admin/orders/${orderId}`);
  const back = String(fd.get("back") ?? "");
  if (back) revalidatePath(back);
}

export async function saveTaxDocs(fd: FormData) {
  const u = await guard("orders");
  const id = String(fd.get("id"));
  const ewayBillNo = String(fd.get("ewayBillNo") ?? "").replace(/\s/g, "");
  const irn = String(fd.get("irn") ?? "").trim();
  if (ewayBillNo && !/^\d{12}$/.test(ewayBillNo)) throw new Error("E-way bill number has 12 digits");
  const order = await db.order.findUniqueOrThrow({ where: { id } });
  await db.order.update({
    where: { id },
    data: {
      ewayBillNo: ewayBillNo || null, irn: irn || null,
      events: { create: { status: order.status, actor: u.phone, note: `Tax documents updated${ewayBillNo ? ` · e-way bill ${ewayBillNo}` : ""}${irn ? " · IRN added" : ""}` } },
    },
  });
  await logActivity(u.phone, "orders", "updated tax documents", { target: order.number, targetId: id, detail: `${ewayBillNo ? `e-way bill ${ewayBillNo}` : "no e-way bill"}${irn ? " · IRN added" : ""}` });
  revalidatePath(`/admin/orders/${id}`);
}

export async function sendQuote(fd: FormData) {
  const u = await guard("b2b");
  if (!canDecideB2B(u.role)) throw new Error("Quotes are priced by sales or a manager");
  const id = String(fd.get("id"));
  const q = await db.quote.findUniqueOrThrow({ where: { id }, include: { items: true, business: { include: { user: true } } } });
  if (!["REQUESTED", "SENT"].includes(q.status)) throw new Error("This quote is closed");
  const updates = q.items.map((i) => {
    const unit = paise(fd.get(`price_${i.id}`));
    const qty = Math.floor(Number(fd.get(`qty_${i.id}`)) || i.qty);
    if (unit <= 0 || qty <= 0) throw new Error("Every line needs a price and quantity");
    return db.quoteItem.update({ where: { id: i.id }, data: { unitPaise: unit, qty } });
  });
  const validDays = Math.max(1, Number(fd.get("validDays")) || 7);
  await db.$transaction([
    ...updates,
    db.quote.update({
      where: { id },
      data: {
        status: "SENT", sentAt: new Date(), sentBy: u.phone, validUntil: new Date(Date.now() + validDays * 86400000),
        freightPaise: paise(fd.get("freight")), salesNote: String(fd.get("salesNote") ?? "").trim() || null,
      },
    }),
  ]);
  await notify("WHATSAPP", q.business.user.phone, "b2b_quote_sent", `Your Nutri Foodzee quote ${q.number} is ready. Review and accept it at ${siteUrl()}/b2b/quotes/${q.number}`);
  await logActivity(u.phone, "b2b", "sent quote", { target: q.number, detail: q.business.businessName });
  revalidatePath(`/admin/b2b/quotes/${id}`);
}

export async function updateLead(fd: FormData) {
  const u = await guard("b2b");
  const lead = await db.lead.update({ where: { id: String(fd.get("id")) }, data: { status: String(fd.get("status")) } });
  await logActivity(u.phone, "b2b", "updated enquiry", { targetId: lead.id, detail: `status → ${lead.status}` });
  revalidatePath("/admin/b2b/leads");
}

export async function saveVariantB2B(fd: FormData) {
  const u = await guard("products");
  const variantId = String(fd.get("variantId"));
  const casePack = Math.max(1, Math.floor(Number(fd.get("casePack")) || 1));
  const b2bMinCases = Math.max(1, Math.floor(Number(fd.get("minCases")) || 1));
  const ops = [db.variant.update({ where: { id: variantId }, data: { casePack, b2bMinCases } })];
  for (const tier of Object.keys(TIERS)) {
    const v = String(fd.get(`tier_${tier}`) ?? "").trim();
    ops.push(
      v
        ? (db.tierPrice.upsert({
            where: { variantId_tier: { variantId, tier } },
            update: { pricePaise: paise(v) },
            create: { variantId, tier, pricePaise: paise(v) },
          }) as never)
        : (db.tierPrice.deleteMany({ where: { variantId, tier } }) as never),
    );
  }
  await db.$transaction(ops);
  const v = await db.variant.findUnique({ where: { id: variantId }, select: { sku: true } });
  await logActivity(u.phone, "products", "saved business prices", { target: v?.sku ?? variantId, targetId: variantId, detail: `case of ${casePack}, min ${b2bMinCases} cases; ${Object.keys(TIERS).map((t) => `${t} ${String(fd.get(`tier_${t}`) ?? "").trim() || "default"}`).join(", ")}` });
  revalidatePath(`/admin/products/${String(fd.get("productId"))}`);
}

/* ---------- Subscriptions & loyalty ---------- */

export async function runRenewalsNow() {
  const u = await guard("subscriptions");
  const { runSubscriptions } = await import("@/lib/orders/subscriptions");
  const r = await runSubscriptions();
  await logActivity(u.phone, "subscriptions", "ran renewals now", { detail: JSON.stringify(r).slice(0, 300) });
  revalidatePath("/admin/subscriptions");
  redirect(`/admin/subscriptions?ran=${encodeURIComponent(JSON.stringify(r))}`);
}

export async function adminSubscriptionAction(fd: FormData) {
  const u = await guard("subscriptions");
  const id = String(fd.get("id"));
  const action = String(fd.get("op"));
  if (action === "cancel") await db.subscription.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: "Cancelled by support" } });
  if (action === "due-now") await db.subscription.update({ where: { id }, data: { nextRunAt: new Date() } });
  await logActivity(u.phone, "subscriptions", action === "cancel" ? "cancelled subscription" : "made subscription due now", { targetId: id });
  revalidatePath("/admin/subscriptions");
}

