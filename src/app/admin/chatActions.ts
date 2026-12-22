"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { canSend } from "@/lib/marketing/campaigns";
import { createTicketThread, postStaffReply, setThreadStatus } from "@/lib/messaging/chat";
import { normalisePhone } from "@/lib/auth/auth";
import { cleanBody } from "@/lib/messaging/chatRules";
import { TICKET_CATEGORIES, TICKET_PRIORITIES, isCategory, isPriority, ticketRef } from "@/lib/messaging/ticketRules";
import crypto from "node:crypto";

export type ChatResult = { error?: string; ok?: boolean; at?: number; message?: string } | undefined;

/** Anyone with Customers access answers chats; deleting one (spam) needs an admin or manager. */
async function guard() {
  const u = await requireStaff("customers");
  if (!u) throw new Error("You don't have access to chats");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

const refresh = (id: string) => {
  revalidatePath("/admin/chats");
  revalidatePath(`/admin/chats/${id}`);
};

export async function replyChat(_: ChatResult, fd: FormData): Promise<ChatResult> {
  try {
    const u = await guard();
    const id = String(fd.get("id") ?? "");
    const r = await postStaffReply(id, { name: u.name, phone: u.phone }, String(fd.get("body") ?? ""));
    if (!r.ok) return { error: r.error };
    // A reply that ends the chat ("Send and close").
    if (fd.get("intent") === "close") await setThreadStatus(id, "CLOSED", u.phone);
    refresh(id);
    return { ok: true, at: Date.now(), message: r.alerted ? "Sent. They've left the store, so it also went to their WhatsApp." : undefined };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't send. Please try again." };
  }
}

export async function setChatStatus(fd: FormData) {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  const status = fd.get("status") === "OPEN" ? "OPEN" : "CLOSED";
  await setThreadStatus(id, status, u.phone);
  refresh(id);
}

export async function deleteChat(fd: FormData) {
  const u = await guard();
  if (!canSend(u.role)) throw new Error("Only admins and managers can delete chats.");
  const id = String(fd.get("id") ?? "");
  const t = await db.chatThread.delete({ where: { id }, select: { name: true, _count: { select: { messages: true } } } }).catch(() => null);
  if (t) await logActivity(u.phone, "customers", "deleted a store chat", { target: t.name ?? "Visitor", targetId: id, detail: `${t._count.messages} message(s)` });
  revalidatePath("/admin/chats");
  redirect("/admin/chats");
}

/** Ticket details (QA-168): category, priority, who owns it and the order it's about. */
export async function updateTicket(_: ChatResult, fd: FormData): Promise<ChatResult> {
  try {
    const u = await guard();
    const id = String(fd.get("id") ?? "");
    const category = String(fd.get("category") ?? "");
    const priority = String(fd.get("priority") ?? "");
    const assigneeId = String(fd.get("assigneeId") ?? "") || null;
    const orderNumber = String(fd.get("orderNumber") ?? "").trim().toUpperCase() || null;
    if (!isCategory(category) || !isPriority(priority)) return { error: "Choose a category and priority." };
    if (orderNumber && !(await db.order.findUnique({ where: { number: orderNumber }, select: { id: true } }))) return { error: `There's no order ${orderNumber}.` };
    if (assigneeId && !(await db.user.findFirst({ where: { id: assigneeId, role: { not: "CUSTOMER" }, deletedAt: null }, select: { id: true } }))) return { error: "That staff member wasn't found." };
    const before = await db.chatThread.findUnique({ where: { id }, select: { ticketNo: true, assigneeId: true, priority: true, category: true } });
    if (!before) return { error: "This ticket no longer exists." };
    await db.chatThread.update({ where: { id }, data: { category, priority, assigneeId, orderNumber } });
    const changes = [
      before.category !== category && `category ${TICKET_CATEGORIES[category]}`,
      before.priority !== priority && `priority ${TICKET_PRIORITIES[priority]}`,
      before.assigneeId !== assigneeId && (assigneeId ? "assigned" : "unassigned"),
    ].filter(Boolean).join(", ");
    if (changes) await logActivity(u.phone, "customers", "updated a support ticket", { target: ticketRef(before.ticketNo), targetId: id, detail: changes });
    refresh(id);
    return { ok: true, at: Date.now(), message: "Saved." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't save. Please try again." };
  }
}

/** A staff-only note on a ticket. */
export async function addTicketNote(_: ChatResult, fd: FormData): Promise<ChatResult> {
  try {
    const u = await guard();
    const id = String(fd.get("id") ?? "");
    const body = cleanBody(String(fd.get("body") ?? ""), 2000);
    if (!body) return { error: "Type a note first." };
    await db.chatNote.create({ data: { threadId: id, body, staffName: (u.name?.trim() || u.phone).slice(0, 60) } });
    refresh(id);
    return { ok: true, at: Date.now() };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't save the note." };
  }
}

/** Logs a phone call, email or walk-in as a ticket, so every request is tracked in one place. */
export async function createStaffTicket(_: ChatResult, fd: FormData): Promise<ChatResult> {
  let id: string;
  try {
    const u = await guard();
    const name = cleanBody(String(fd.get("name") ?? ""), 80) || null;
    const phoneRaw = String(fd.get("phone") ?? "").trim();
    const phone = phoneRaw ? normalisePhone(phoneRaw) : null;
    if (phoneRaw && !phone) return { error: "Enter a 10-digit mobile number, or leave it blank." };
    const body = cleanBody(String(fd.get("body") ?? ""));
    if (!body) return { error: "Write what the customer asked for." };
    const category = String(fd.get("category") ?? "");
    const priority = String(fd.get("priority") ?? "NORMAL");
    const via = String(fd.get("via") ?? "Phone").slice(0, 20);
    const user = phone ? await db.user.findUnique({ where: { phone }, select: { id: true, name: true, role: true } }) : null;
    const t = await createTicketThread({
      tokenHash: crypto.createHash("sha256").update(crypto.randomBytes(24)).digest("hex"),
      userId: user?.role === "CUSTOMER" ? user.id : null, name: name ?? user?.name ?? null, phone, page: `staff:${via}`, locale: "en",
      ...(isCategory(category) ? { category } : {}), priority: isPriority(priority) ? priority : "NORMAL", assigneeId: u.id,
      messages: { create: { from: "CUSTOMER", body: `(${via}) ${body}` } },
    });
    await logActivity(u.phone, "customers", "logged a support ticket", { target: ticketRef(t.ticketNo), targetId: t.id, detail: via });
    id = t.id;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't create the ticket." };
  }
  revalidatePath("/admin/chats");
  redirect(`/admin/chats/${id}`);
}
