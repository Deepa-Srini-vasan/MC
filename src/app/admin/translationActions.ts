"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { isTrKind, TR_FIELDS, TR_LOCALES, TR_TAB_LABEL } from "./(panel)/translations/spec";

type Result = { error?: string; ok?: boolean; message?: string; at?: number } | undefined;

const MAX = 20_000;

/**
 * Saves the Tamil and Hindi text for one product / category / recipe (Admin → Translations).
 * Empty fields are stored as empty (null) so the storefront falls back to English for them.
 */
export async function saveTranslations(_prev: Result, fd: FormData): Promise<Result> {
  const u = await requireStaff("products");
  if (!u) return { error: "You don't have access to this area" };
  if (u.mustChangePassword) return { error: "Set your own password first" };
  const kind = String(fd.get("kind") ?? "");
  const id = String(fd.get("id") ?? "");
  if (!isTrKind(kind) || !id) return { error: "Something went wrong. Please try again." };

  const fields = TR_FIELDS[kind].map((f) => f.key);
  const changed: string[] = [];
  try {
    let title = "";
    let path = "";
    if (kind === "products") {
      const p = await db.product.findUnique({ where: { id }, select: { name: true, slug: true } });
      if (!p) return { error: "This product no longer exists" };
      [title, path] = [p.name, `/p/${p.slug}`];
    } else if (kind === "categories") {
      const c = await db.category.findUnique({ where: { id }, select: { name: true, slug: true } });
      if (!c) return { error: "This category no longer exists" };
      [title, path] = [c.name, `/c/${c.slug}`];
    } else {
      const a = await db.article.findUnique({ where: { id }, select: { title: true, slug: true } });
      if (!a) return { error: "This recipe no longer exists" };
      [title, path] = [a.title, `/recipes/${a.slug}`];
    }

    for (const { code: locale } of TR_LOCALES) {
      const data: Record<string, string | null> = {};
      for (const f of fields) {
        const v = String(fd.get(`${locale}.${f}`) ?? "").replace(/\r\n/g, "\n").trim();
        if (v.length > MAX) return { error: `${TR_TAB_LABEL[kind]}: a ${locale} field is too long (max ${MAX} characters)` };
        data[f] = v || null;
      }
      const filled = Object.values(data).filter(Boolean).length;
      if (kind === "products") {
        const where = { productId_locale: { productId: id, locale } };
        if (!filled) await db.productTranslation.deleteMany({ where: { productId: id, locale } });
        else await db.productTranslation.upsert({ where, create: { productId: id, locale, ...data }, update: data });
      } else if (kind === "categories") {
        const where = { categoryId_locale: { categoryId: id, locale } };
        if (!filled) await db.categoryTranslation.deleteMany({ where: { categoryId: id, locale } });
        else await db.categoryTranslation.upsert({ where, create: { categoryId: id, locale, ...data }, update: data });
      } else {
        const where = { articleId_locale: { articleId: id, locale } };
        if (!filled) await db.articleTranslation.deleteMany({ where: { articleId: id, locale } });
        else await db.articleTranslation.upsert({ where, create: { articleId: id, locale, ...data }, update: data });
      }
      changed.push(`${locale} ${filled}/${fields.length}`);
    }

    await logActivity(u.phone, "products", "saved translations", { target: title, targetId: id, detail: `${kind}: ${changed.join(", ")}` });
    revalidatePath("/admin/translations");
    for (const l of ["", "/ta", "/hi"]) revalidatePath(`${l}${path}`);
    return { ok: true, message: "Saved. The Tamil and Hindi pages now use this text.", at: Date.now() };
  } catch (e) {
    console.error(e);
    return { error: "Something went wrong. Please try again." };
  }
}
