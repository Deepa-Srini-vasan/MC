"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { needsApproval } from "@/lib/catalog/productApproval";
import { MAX_VIDEOS, PROVIDER_LABEL, cleanTitle, moveInList, parseVideoUrl } from "@/lib/catalog/productVideoRules";

type Result = { error?: string; ok?: string };
class UserError extends Error {}
const ID = /^[a-z0-9]{8,40}$/i;

async function guard() {
  const u = await requireStaff("products");
  if (!u) throw new UserError("You don't have access to products");
  if (u.mustChangePassword) throw new UserError("Set your own password first");
  return u;
}
const fail = (e: unknown): Result => (e instanceof UserError ? { error: e.message } : (console.error(e), { error: "Something went wrong. Please try again." }));
function refresh(productId: string, slug: string) {
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/admin/products/approvals");
  revalidatePath(`/p/${slug}`);
}
async function videoAndProduct(fd: FormData) {
  const id = String(fd.get("id") ?? "");
  const v = ID.test(id) ? await db.productVideo.findUnique({ where: { id }, include: { product: { select: { id: true, name: true, slug: true } } } }) : null;
  if (!v) throw new UserError("That video is no longer on this product");
  return v;
}

export async function addProductVideo(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const productId = String(fd.get("productId") ?? "");
    const p = ID.test(productId) ? await db.product.findUnique({ where: { id: productId }, select: { id: true, name: true, slug: true, isActive: true, _count: { select: { videos: true } } } }) : null;
    if (!p) return { error: "This product no longer exists" };
    if (p._count.videos >= MAX_VIDEOS) return { error: `A product can have up to ${MAX_VIDEOS} videos. Remove one first.` };
    const parsed = parseVideoUrl(String(fd.get("url") ?? "").slice(0, 600));
    if ("error" in parsed) return { error: parsed.error };
    if (await db.productVideo.findFirst({ where: { productId, provider: parsed.provider, ref: parsed.ref }, select: { id: true } })) return { error: "This video is already on the product" };
    const title = cleanTitle(String(fd.get("title") ?? ""), p.name);
    const held = p.isActive && (await needsApproval(u));
    const last = await db.productVideo.findFirst({ where: { productId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
    await db.productVideo.create({ data: { productId, ...parsed, title, sortOrder: (last?.sortOrder ?? -1) + 1, approved: !held, addedBy: u.phone } });
    await logActivity(u.phone, "products", held ? "asked to add product video" : "added product video", { target: p.name, targetId: p.id, detail: `${PROVIDER_LABEL[parsed.provider]} · ${title}${held ? " · waiting for approval" : ""}` });
    refresh(p.id, p.slug);
    return { ok: held ? "Added. It shows on the store once an admin approves it." : "Video added." };
  } catch (e) {
    return fail(e);
  }
}

export async function removeProductVideo(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const v = await videoAndProduct(fd);
    await db.productVideo.delete({ where: { id: v.id } });
    await logActivity(u.phone, "products", v.approved ? "removed product video" : "turned down product video", { target: v.product.name, targetId: v.product.id, detail: v.title });
    refresh(v.product.id, v.product.slug);
    return { ok: "Removed." };
  } catch (e) {
    return fail(e);
  }
}

export async function moveProductVideo(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    await guard();
    const v = await videoAndProduct(fd);
    const dir = fd.get("dir") === "up" ? "up" : "down";
    const list = await db.productVideo.findMany({ where: { productId: v.productId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } });
    const next = moveInList(list, v.id, dir);
    await db.$transaction(next.map((x, i) => db.productVideo.update({ where: { id: x.id }, data: { sortOrder: i } })));
    refresh(v.product.id, v.product.slug);
    return { ok: "Moved." };
  } catch (e) {
    return fail(e);
  }
}

export async function approveProductVideo(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    if (u.role !== "ADMIN") return { error: "Only admins can approve videos" };
    const v = await videoAndProduct(fd);
    if (v.approved) return { ok: "Already approved." };
    await db.productVideo.update({ where: { id: v.id }, data: { approved: true } });
    await logActivity(u.phone, "products", "approved product video", { target: v.product.name, targetId: v.product.id, detail: `${v.title} (added by ${v.addedBy})` });
    refresh(v.product.id, v.product.slug);
    return { ok: "Approved: it's on the store now." };
  } catch (e) {
    return fail(e);
  }
}
