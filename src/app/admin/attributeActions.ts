"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { attributesForProduct } from "@/lib/catalog/attributes";
import {
  ATTRIBUTE_LIMITS, ATTRIBUTE_TYPE_LABEL, FILTERABLE_TYPES, buildOptions, isAttributeType, normaliseValue, parseOptions, slugCode, uniqueCode,
} from "@/lib/catalog/attributeRules";

type Result = { error?: string; ok?: boolean; message?: string; at?: number } | undefined;

class UserError extends Error {}

/** Same access as editing products. */
async function guard() {
  const u = await requireStaff("products");
  if (!u) throw new UserError("You don't have access to products");
  if (u.mustChangePassword) throw new UserError("Set your own password first");
  return u;
}

const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const opt = (fd: FormData, k: string, max: number) => str(fd, k, max) || null;
const done = (message?: string): Result => ({ ok: true, message, at: Date.now() });
const fail = (e: unknown): Result => {
  if (e instanceof UserError) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong. Please try again." };
};

const refreshStore = () => {
  revalidatePath("/admin/attributes");
  revalidatePath("/c/[slug]", "page");
  revalidatePath("/p/[slug]", "page");
};

/** Removes deleted choice codes from saved product values. Returns how many products changed. */
async function dropCodes(attributeId: string, removed: string[]) {
  if (!removed.length) return 0;
  const rows = await db.productAttributeValue.findMany({ where: { attributeId } });
  let changed = 0;
  for (const r of rows) {
    const kept = r.value.split(",").filter((c) => !removed.includes(c));
    if (kept.length === r.value.split(",").length) continue;
    changed++;
    if (kept.length) await db.productAttributeValue.update({ where: { id: r.id }, data: { value: kept.join(",") } });
    else await db.productAttributeValue.delete({ where: { id: r.id } });
  }
  return changed;
}

export async function saveAttribute(_: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const existing = id ? await db.productAttribute.findUnique({ where: { id }, include: { _count: { select: { values: true } } } }) : null;
    if (id && !existing) return { error: "This attribute no longer exists. Reload the page." };

    const name = str(fd, "name", ATTRIBUTE_LIMITS.nameMax);
    if (name.length < 2) return { error: "Enter a name, e.g. Cooking time." };
    const type = existing && existing._count.values > 0 ? existing.type : str(fd, "type");
    if (!isAttributeType(type)) return { error: "Choose what kind of value it holds." };
    if (existing && existing.type !== type && existing._count.values > 0) return { error: "The kind can't change once products have a value." };

    let options = "[]";
    let removed: string[] = [];
    if (type === "CHOICE" || type === "MULTI") {
      const codes = fd.getAll("optCode").map(String), en = fd.getAll("optEn").map(String), ta = fd.getAll("optTa").map(String), hi = fd.getAll("optHi").map(String);
      const built = buildOptions(en.map((e, i) => ({ code: codes[i], en: e, ta: ta[i], hi: hi[i] })));
      if (!built.ok) return { error: built.error };
      if (built.options.length < 2) return { error: "Add at least two choices." };
      const before = parseOptions(existing?.options);
      // Codes come from the page; only ones this attribute really had may be kept.
      const unknown = built.options.filter((o) => codes.includes(o.code) && !before.some((b) => b.code === o.code));
      if (unknown.length) return { error: "The list changed in another tab. Reload the page and try again." };
      removed = before.map((b) => b.code).filter((c) => !built.options.some((o) => o.code === c));
      options = JSON.stringify(built.options);
    }

    const categories = await db.category.findMany({ select: { id: true } });
    const categoryIds = fd.getAll("categoryIds").map(String).filter((c) => categories.some((x) => x.id === c));
    const filterable = fd.get("filterable") === "on" && FILTERABLE_TYPES.includes(type);
    const data = {
      name, nameTa: opt(fd, "nameTa", ATTRIBUTE_LIMITS.nameMax), nameHi: opt(fd, "nameHi", ATTRIBUTE_LIMITS.nameMax), type,
      unit: type === "NUMBER" ? opt(fd, "unit", ATTRIBUTE_LIMITS.unitMax) : null,
      unitTa: type === "NUMBER" ? opt(fd, "unitTa", ATTRIBUTE_LIMITS.unitMax) : null,
      unitHi: type === "NUMBER" ? opt(fd, "unitHi", ATTRIBUTE_LIMITS.unitMax) : null,
      options, showOnProduct: fd.get("showOnProduct") === "on", filterable,
      categoryIds: categoryIds.length === categories.length ? "" : categoryIds.join(","),
      sort: Math.max(0, Math.min(999, Math.round(Number(fd.get("sort") ?? 0)) || 0)),
    };

    if (existing) {
      await db.productAttribute.update({ where: { id }, data });
      const changed = await dropCodes(id, removed);
      await logActivity(u.phone, "products", "changed a product attribute", { target: name, targetId: id, detail: removed.length ? `removed choice(s) ${removed.join(", ")} (${changed} product(s))` : undefined });
      refreshStore();
      return done(changed ? `Saved. The removed choice was taken off ${changed} product${changed === 1 ? "" : "s"}.` : "Saved.");
    }
    if ((await db.productAttribute.count()) >= ATTRIBUTE_LIMITS.maxAttributes) return { error: `At most ${ATTRIBUTE_LIMITS.maxAttributes} attributes.` };
    const taken = (await db.productAttribute.findMany({ select: { key: true } })).map((a) => a.key);
    const key = uniqueCode(slugCode(name, "detail"), taken);
    const a = await db.productAttribute.create({ data: { ...data, key } });
    await logActivity(u.phone, "products", "added a product attribute", { target: name, targetId: a.id, detail: ATTRIBUTE_TYPE_LABEL[type].label });
    refreshStore();
    return done(`Added “${name}”. Fill it in on each product's page.`);
  } catch (e) {
    return fail(e);
  }
}

export async function deleteAttribute(_: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id");
    const a = await db.productAttribute.delete({ where: { id }, select: { name: true, _count: { select: { values: true } } } }).catch(() => null);
    if (!a) return { error: "Already deleted." };
    await logActivity(u.phone, "products", "deleted a product attribute", { target: a.name, targetId: id, detail: `${a._count.values} product value(s) removed` });
    refreshStore();
    return done(`Deleted “${a.name}”.`);
  } catch (e) {
    return fail(e);
  }
}

/** Saves one product's attribute values (fields attr_<id>, plus attr_<id>_ta / _hi for text). */
export async function saveProductAttributes(_: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const productId = str(fd, "productId");
    const p = await db.product.findUnique({ where: { id: productId }, select: { id: true, name: true, slug: true, categoryId: true } });
    if (!p) return { error: "This product no longer exists." };
    const rows = await attributesForProduct(p.id, p.categoryId);
    const changed: string[] = [];
    const writes = [];
    for (const { attr, value } of rows) {
      const field = `attr_${attr.id}`;
      // Only attributes that were on the form (an empty set of checkboxes sends nothing, so a marker says it was there).
      if (!fd.has(`present_${attr.id}`)) continue;
      const raw = attr.type === "MULTI" ? fd.getAll(field).map(String) : str(fd, field, 400);
      const r = normaliseValue(attr, raw);
      if (!r.ok) return { error: r.error };
      const ta = attr.type === "TEXT" && r.value ? opt(fd, `${field}_ta`, ATTRIBUTE_LIMITS.textMax) : null;
      const hi = attr.type === "TEXT" && r.value ? opt(fd, `${field}_hi`, ATTRIBUTE_LIMITS.textMax) : null;
      const same = (value?.value ?? null) === r.value && (value?.valueTa ?? null) === ta && (value?.valueHi ?? null) === hi;
      if (same) continue;
      changed.push(attr.name);
      writes.push(r.value === null
        ? db.productAttributeValue.deleteMany({ where: { productId: p.id, attributeId: attr.id } })
        : db.productAttributeValue.upsert({
            where: { productId_attributeId: { productId: p.id, attributeId: attr.id } },
            create: { productId: p.id, attributeId: attr.id, value: r.value, valueTa: ta, valueHi: hi },
            update: { value: r.value, valueTa: ta, valueHi: hi },
          }));
    }
    if (!writes.length) return done("Nothing changed.");
    await db.$transaction(writes);
    await logActivity(u.phone, "products", "changed product details", { target: p.name, targetId: p.id, detail: changed.join(", ") });
    revalidatePath(`/admin/products/${p.id}`);
    revalidatePath(`/p/${p.slug}`);
    return done("Product details saved.");
  } catch (e) {
    return fail(e);
  }
}
