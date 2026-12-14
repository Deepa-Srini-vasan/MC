"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { logActivity } from "@/lib/audit";
import { canSend } from "@/lib/campaigns";
import { postStaffReply, setThreadStatus } from "@/lib/chat";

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
