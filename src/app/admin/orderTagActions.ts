"use server";

import { NO_ORDER_WORK, canWorkOrders } from "@/lib/orders/refundLimits";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { changeOrderStatus, ORDER_STATUS_LABEL, StatusMoveError } from "@/lib/orders/orders";
import { DUPLICATE_CANCEL_REASON, PRIORITY_LABEL, TAG_COLORS, ensureAutoTag, isPriority } from "@/lib/orders/orderTags";

/* Order tags, priority and the duplicate check (src/lib/orders/orderTags.ts). Every change: logActivity + an OrderEvent note. */

async function guard() {
  const u = await requireStaff("orders");
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  if (!canWorkOrders(u.role)) throw new Error(NO_ORDER_WORK);
  return u;
}

/** Creating, renaming and deleting tags changes them for everyone: admins and managers only. */
async function managerGuard() {
  const u = await guard();
  if (!["ADMIN", "MANAGER"].includes(u.role)) throw new Error("Only admins and managers can change the tag list");
  return u;
}

const ID_RE = /^[a-z0-9]{8,40}$/i;
const id = (fd: FormData, k: string) => {
  const v = String(fd.get(k) ?? "");
  return ID_RE.test(v) ? v : "";
};
const cleanName = (v: FormDataEntryValue | null) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 30);

function back(to: string, notice: string): never {
  redirect(`${to}${to.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice)}`);
}

/* ---------- The tag list (Orders → Tags) ---------- */

export async function saveOrderTag(fd: FormData) {
  const u = await managerGuard();
  const tagId = id(fd, "tagId");
  const name = cleanName(fd.get("name"));
  const color = String(fd.get("color") ?? "grey");
  if (name.length < 2) back("/admin/orders/tags", "Give the tag a name (2–30 characters).");
  if (!(color in TAG_COLORS)) back("/admin/orders/tags", "Choose a colour.");
  const clash = await db.orderTag.findUnique({ where: { name } });
  if (clash && clash.id !== tagId) back("/admin/orders/tags", `There is already a tag called “${name}”.`);
  if (tagId) {
    const before = await db.orderTag.findUnique({ where: { id: tagId } });
    if (!before) back("/admin/orders/tags", "Tag not found.");
    await db.orderTag.update({ where: { id: tagId }, data: { name, color } });
    await logActivity(u.phone, "orders", "changed order tag", { target: name, targetId: tagId, detail: `${before.name} (${before.color}) → ${name} (${color})` });
  } else {
    const t = await db.orderTag.create({ data: { name, color } });
    await logActivity(u.phone, "orders", "created order tag", { target: name, targetId: t.id, detail: color });
  }
  revalidatePath("/admin/orders");
  back("/admin/orders/tags", tagId ? `Saved “${name}”.` : `Added “${name}”.`);
}

export async function deleteOrderTag(fd: FormData) {
  const u = await managerGuard();
  const tagId = id(fd, "tagId");
  const t = tagId ? await db.orderTag.findUnique({ where: { id: tagId }, include: { _count: { select: { orders: true } } } }) : null;
  if (!t) back("/admin/orders/tags", "Tag not found.");
  if (t.auto) back("/admin/orders/tags", `“${t.name}” is added automatically, so it can't be deleted. Rename or recolour it instead, or turn automatic tags off in Settings.`);
  await db.orderTag.delete({ where: { id: t.id } });
  await logActivity(u.phone, "orders", "deleted order tag", { target: t.name, targetId: t.id, detail: `was on ${t._count.orders} orders` });
  revalidatePath("/admin/orders");
  back("/admin/orders/tags", `Deleted “${t.name}” (removed from ${t._count.orders} order${t._count.orders === 1 ? "" : "s"}).`);
}

/* ---------- One order ---------- */

export async function addTagToOrder(fd: FormData) {
  const u = await guard();
  const orderId = id(fd, "orderId");
  const tagId = id(fd, "tagId");
  const [o, t] = await Promise.all([
    orderId ? db.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, status: true } }) : null,
    tagId ? db.orderTag.findUnique({ where: { id: tagId } }) : null,
  ]);
  if (!o || !t) return;
  const exists = await db.orderTagLink.findUnique({ where: { orderId_tagId: { orderId: o.id, tagId: t.id } } });
  if (exists) return;
  await db.$transaction([
    db.orderTagLink.create({ data: { orderId: o.id, tagId: t.id, addedBy: u.phone } }),
    db.orderEvent.create({ data: { orderId: o.id, status: o.status, actor: u.phone, note: `Tag added: ${t.name}` } }),
  ]);
  await logActivity(u.phone, "orders", "tagged order", { target: o.number, targetId: o.id, detail: t.name });
  revalidatePath(`/admin/orders/${o.id}`);
}

export async function removeTagFromOrder(fd: FormData) {
  const u = await guard();
  const orderId = id(fd, "orderId");
  const tagId = id(fd, "tagId");
  const link = orderId && tagId ? await db.orderTagLink.findUnique({ where: { orderId_tagId: { orderId, tagId } }, include: { tag: true, order: { select: { number: true, status: true, duplicateCheck: true } } } }) : null;
  if (!link) return;
  await db.$transaction([
    db.orderTagLink.delete({ where: { orderId_tagId: { orderId, tagId } } }),
    // Taking "Possible duplicate" off by hand is the same as "Not a duplicate".
    ...(link.tag.auto === "DUPLICATE" && link.order.duplicateCheck === "FLAGGED" ? [db.order.update({ where: { id: orderId }, data: { duplicateCheck: "CLEARED" } })] : []),
    db.orderEvent.create({ data: { orderId, status: link.order.status, actor: u.phone, note: `Tag removed: ${link.tag.name}` } }),
  ]);
  await logActivity(u.phone, "orders", "removed order tag", { target: link.order.number, targetId: orderId, detail: link.tag.name });
  revalidatePath(`/admin/orders/${orderId}`);
}

export async function setOrderPriority(fd: FormData) {
  const u = await guard();
  const orderId = id(fd, "orderId");
  const p = Number(fd.get("priority"));
  if (!orderId || !isPriority(p)) return;
  const o = await db.order.findUnique({ where: { id: orderId }, select: { number: true, status: true, priority: true } });
  if (!o || o.priority === p) return;
  await db.order.update({
    where: { id: orderId },
    data: { priority: p, events: { create: { status: o.status, actor: u.phone, note: `Priority ${PRIORITY_LABEL[o.priority]} → ${PRIORITY_LABEL[p]}` } } },
  });
  await logActivity(u.phone, "orders", "changed order priority", { target: o.number, targetId: orderId, detail: `${PRIORITY_LABEL[o.priority]} → ${PRIORITY_LABEL[p]}` });
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/pack");
}

/* ---------- Bulk, from the orders list ---------- */

export async function bulkAddTag(fd: FormData) {
  const u = await guard();
  const ids = [...new Set(fd.getAll("ids").map(String).filter((v) => ID_RE.test(v)))].slice(0, 200);
  const q = new URLSearchParams(String(fd.get("back") ?? ""));
  q.delete("notice");
  const done = (notice: string): never => back(`/admin/orders${q.size ? `?${q}` : ""}`, notice);
  const tagId = id(fd, "bulkTagId");
  const t = tagId ? await db.orderTag.findUnique({ where: { id: tagId } }) : null;
  if (!t) return done("Choose a tag to add.");
  if (ids.length === 0) return done("Tick at least one order first.");
  const orders = await db.order.findMany({ where: { id: { in: ids } }, select: { id: true, number: true, status: true, tags: { where: { tagId: t.id }, select: { tagId: true } } } });
  const todo = orders.filter((o) => o.tags.length === 0);
  if (todo.length) {
    await db.$transaction([
      ...todo.map((o) => db.orderTagLink.create({ data: { orderId: o.id, tagId: t.id, addedBy: u.phone } })),
      ...todo.map((o) => db.orderEvent.create({ data: { orderId: o.id, status: o.status, actor: u.phone, note: `Tag added: ${t.name} (bulk from orders list)` } })),
    ]);
    await logActivity(u.phone, "orders", "bulk tagged orders", { target: `${todo.length} orders`, detail: `${t.name}: ${todo.map((o) => o.number).join(", ")}` });
  }
  revalidatePath("/admin/orders");
  const already = orders.length - todo.length;
  return done(`Tag “${t.name}” added to ${todo.length} order${todo.length === 1 ? "" : "s"}.${already ? ` ${already} already had it.` : ""}`);
}

/* ---------- Possible duplicates ---------- */

export async function cancelDuplicateOrder(fd: FormData) {
  const u = await guard();
  const orderId = id(fd, "orderId");
  const o = orderId ? await db.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, status: true, duplicateOfId: true, duplicateCheck: true } }) : null;
  if (!o) return;
  const to = `/admin/orders/${o.id}`;
  if (o.duplicateCheck !== "FLAGGED") back(to, "This order isn't flagged as a possible duplicate.");
  const first = o.duplicateOfId ? await db.order.findUnique({ where: { id: o.duplicateOfId }, select: { number: true } }) : null;
  try {
    // The normal staff cancel: stock, coupons/offers, wallet and partial-COD advance are handled by changeOrderStatus;
    // a prepaid order goes to REFUND_PENDING for the usual refund form.
    await changeOrderStatus(o.id, "CANCELLED", u.phone, {
      onlyFrom: ["PENDING_PAYMENT", "COD_CONFIRM", "CONFIRMED", "PACKED"],
      note: `Duplicate order${first ? ` of ${first.number}` : ""}`,
      cancel: { by: "STAFF", reason: DUPLICATE_CANCEL_REASON, note: first ? `Duplicate of ${first.number}` : null },
    });
  } catch (e) {
    if (e instanceof StatusMoveError || (e instanceof Error && e.message.startsWith("Cannot move"))) {
      back(to, `${o.number} is ${(ORDER_STATUS_LABEL[o.status] ?? o.status).toLowerCase()}, so it can't be cancelled here.`);
    }
    throw e;
  }
  await logActivity(u.phone, "orders", "cancelled duplicate order", { target: o.number, targetId: o.id, detail: first ? `duplicate of ${first.number}` : undefined });
  revalidatePath(to);
  revalidatePath("/admin/orders");
  const after = await db.order.findUnique({ where: { id: o.id }, select: { paymentStatus: true } });
  back(to, after?.paymentStatus === "REFUND_PENDING" ? `${o.number} cancelled. Money was received: record the refund below.` : `${o.number} cancelled as a duplicate.`);
}

export async function clearDuplicateFlag(fd: FormData) {
  const u = await guard();
  const orderId = id(fd, "orderId");
  const o = orderId ? await db.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, status: true, duplicateOfId: true, duplicateCheck: true } }) : null;
  if (!o || o.duplicateCheck !== "FLAGGED") return;
  const tag = await ensureAutoTag("DUPLICATE");
  const first = o.duplicateOfId ? await db.order.findUnique({ where: { id: o.duplicateOfId }, select: { number: true } }) : null;
  await db.$transaction([
    db.order.update({ where: { id: o.id }, data: { duplicateCheck: "CLEARED" } }),
    db.orderTagLink.deleteMany({ where: { orderId: o.id, tagId: tag.id } }),
    db.orderEvent.create({ data: { orderId: o.id, status: o.status, actor: u.phone, note: `Checked: not a duplicate${first ? ` of ${first.number}` : ""}` } }),
  ]);
  await logActivity(u.phone, "orders", "cleared duplicate flag", { target: o.number, targetId: o.id, detail: first ? `not a duplicate of ${first.number}` : undefined });
  revalidatePath(`/admin/orders/${o.id}`);
  revalidatePath("/admin/orders");
}
