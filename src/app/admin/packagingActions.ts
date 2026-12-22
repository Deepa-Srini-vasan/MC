"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { cleanMaterial, PKG_LIMITS } from "@/lib/orders/packagingRules";

type Result = { error?: string; ok?: string };
class UserError extends Error {}

async function guard() {
  const u = await requireStaff("inventory");
  if (!u) throw new UserError("You don't have access to inventory");
  if (u.mustChangePassword) throw new UserError("Set your own password first");
  return u;
}
const fail = (e: unknown): Result => (e instanceof UserError ? { error: e.message } : (console.error(e), { error: "Something went wrong. Please try again." }));
const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);
const ID = /^[a-z0-9]{8,40}$/i;
const whole = (raw: string, min: number, max: number) => { const n = Number(raw); return raw !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null; };

function done(id?: string) {
  revalidatePath("/admin/packaging");
  if (id) revalidatePath(`/admin/packaging/${id}`);
}

/** Add (no id) or edit a material. Stock is changed only through receive / adjust, never here. */
export async function saveMaterial(_prev: Result | undefined, fd: FormData): Promise<Result> {
  let created = "";
  try {
    const u = await guard();
    const id = str(fd, "id", 40);
    const r = cleanMaterial(Object.fromEntries(["name", "unit", "reorderAt", "perOrder", "cost", "sortOrder"].map((k) => [k, str(fd, k)])));
    if ("error" in r) return { error: r.error };
    const clash = await db.packagingMaterial.findUnique({ where: { name: r.ok.name }, select: { id: true } });
    if (clash && clash.id !== id) return { error: `There's already a material called “${r.ok.name}”` };
    if (id) {
      if (!ID.test(id) || !(await db.packagingMaterial.findUnique({ where: { id }, select: { id: true } }))) return { error: "That material no longer exists" };
      await db.packagingMaterial.update({ where: { id }, data: { ...r.ok, isActive: fd.get("isActive") === "on" } });
      await logActivity(u.phone, "inventory", "updated packaging material", { target: r.ok.name, targetId: id });
      done(id);
      return { ok: "Saved" };
    }
    const opening = whole(str(fd, "onHand", 10) || "0", 0, PKG_LIMITS.qty);
    if (opening === null) return { error: "Opening stock must be a whole number, 0 or more" };
    const m = await db.$transaction(async (tx) => {
      const m = await tx.packagingMaterial.create({ data: { ...r.ok, onHand: opening } });
      if (opening) await tx.packagingMovement.create({ data: { materialId: m.id, qty: opening, reason: "RECEIVE", note: "Opening stock", actor: u.phone } });
      return m;
    });
    await logActivity(u.phone, "inventory", "added packaging material", { target: r.ok.name, targetId: m.id, detail: opening ? `${opening} ${r.ok.unit} opening stock` : undefined });
    done();
    created = m.id;
  } catch (e) {
    return fail(e);
  }
  redirect(`/admin/packaging/${created}?created=1`);
}

export async function receivePackaging(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id", 40);
    const qty = whole(str(fd, "qty", 10), 1, PKG_LIMITS.qty);
    const note = str(fd, "note", PKG_LIMITS.note) || null;
    if (qty === null) return { error: "Enter how many arrived (a whole number above 0)" };
    const m = ID.test(id) ? await db.packagingMaterial.findUnique({ where: { id } }) : null;
    if (!m) return { error: "That material no longer exists" };
    await db.$transaction([
      db.packagingMaterial.update({ where: { id }, data: { onHand: { increment: qty } } }),
      db.packagingMovement.create({ data: { materialId: id, qty, reason: "RECEIVE", note, actor: u.phone } }),
    ]);
    await logActivity(u.phone, "inventory", "received packaging", { target: m.name, targetId: id, detail: `+${qty} ${m.unit}${note ? ` · ${note}` : ""}` });
    done(id);
    return { ok: `${qty} ${m.unit} added: ${m.onHand + qty} on hand` };
  } catch (e) {
    return fail(e);
  }
}

/** Sets the counted stock; the difference is logged as a count correction or as damaged / wasted. */
export async function adjustPackaging(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const id = str(fd, "id", 40);
    const count = whole(str(fd, "count", 10), 0, PKG_LIMITS.qty);
    const reason = str(fd, "reason", 10) === "DAMAGE" ? "DAMAGE" : "ADJUST";
    const note = str(fd, "note", PKG_LIMITS.note) || null;
    if (count === null) return { error: "Enter the counted stock (a whole number, 0 or more)" };
    const r = await db.$transaction(async (tx) => {
      const m = ID.test(id) ? await tx.packagingMaterial.findUnique({ where: { id } }) : null;
      if (!m) throw new UserError("That material no longer exists");
      const delta = count - m.onHand;
      if (delta === 0) return { m, delta };
      if (reason === "DAMAGE" && delta > 0) throw new UserError("Damaged / wasted can only lower the stock");
      await tx.packagingMaterial.update({ where: { id }, data: { onHand: count } });
      await tx.packagingMovement.create({ data: { materialId: id, qty: delta, reason, note, actor: u.phone } });
      return { m, delta };
    });
    if (!r.delta) return { ok: "No change: stock already matches" };
    await logActivity(u.phone, "inventory", "adjusted packaging stock", { target: r.m.name, targetId: id, detail: `${r.m.onHand} → ${count} ${r.m.unit} (${reason === "DAMAGE" ? "damaged" : "count"})${note ? ` · ${note}` : ""}` });
    done(id);
    return { ok: `Stock set to ${count} ${r.m.unit}` };
  } catch (e) {
    return fail(e);
  }
}

/** How many units of this material one pack of a variant uses; 0 removes it. */
export async function setPackagingUse(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const materialId = str(fd, "materialId", 40);
    const variantId = str(fd, "variantId", 40);
    const qty = whole(str(fd, "qtyPerUnit", 6), 0, PKG_LIMITS.perPack);
    if (qty === null) return { error: "Units per pack must be a whole number from 0 to 1000" };
    const [m, v] = await Promise.all([
      ID.test(materialId) ? db.packagingMaterial.findUnique({ where: { id: materialId } }) : null,
      ID.test(variantId) ? db.variant.findUnique({ where: { id: variantId }, select: { sku: true } }) : null,
    ]);
    if (!m) return { error: "That material no longer exists" };
    if (!v) return { error: "Choose a pack size" };
    if (qty === 0) await db.packagingUse.deleteMany({ where: { materialId, variantId } });
    else await db.packagingUse.upsert({ where: { materialId_variantId: { materialId, variantId } }, update: { qtyPerUnit: qty }, create: { materialId, variantId, qtyPerUnit: qty } });
    await logActivity(u.phone, "inventory", "set packaging use", { target: m.name, targetId: materialId, detail: qty ? `${qty} ${m.unit} per pack of ${v.sku}` : `no longer used for ${v.sku}` });
    done(materialId);
    return { ok: qty ? `${v.sku} uses ${qty} ${m.unit} per pack` : `Removed for ${v.sku}` };
  } catch (e) {
    return fail(e);
  }
}
