"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";

type Result = { error?: string; ok?: string } | undefined;

async function guard(area: string) {
  const u = await requireStaff(area);
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

/** Loads the customer being changed. Staff accounts are managed on the Staff screens, never here. */
async function customerOf(fd: FormData) {
  const id = String(fd.get("id") ?? "");
  const c = id ? await db.user.findUnique({ where: { id } }) : null;
  if (!c || c.role !== "CUSTOMER") throw new Error("Customer not found");
  if (c.deletedAt) throw new Error("This customer deleted their account; it can't be changed");
  return c;
}

const label = (c: { name: string | null; phone: string }) => (c.name ? `${c.name} (${c.phone})` : c.phone);
const refresh = (id: string) => {
  revalidatePath(`/admin/customers/${id}`);
  revalidatePath("/admin/customers");
};
const fail = (e: unknown, fallback: string): Result => ({ error: e instanceof Error ? e.message : fallback });

const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter a name of at least 2 letters").max(80, "Name is too long (80 characters at most)"),
  email: z.string().trim().max(120, "Email is too long").email("That email address doesn't look right").optional().or(z.literal("")),
});

export async function updateCustomerProfile(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard("customers");
    const c = await customerOf(fd);
    const parsed = profileSchema.safeParse({ name: fd.get("name") ?? "", email: fd.get("email") ?? "" });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Please check the details" };
    const name = parsed.data.name;
    const email = parsed.data.email || null;
    if (name === c.name && email === c.email) return { ok: "No changes to save" };
    await db.user.update({ where: { id: c.id }, data: { name, email } });
    const changes = [name !== c.name && `name "${c.name ?? ""}" → "${name}"`, email !== c.email && `email "${c.email ?? ""}" → "${email ?? ""}"`].filter(Boolean).join(", ");
    await logActivity(staff.phone, "customers", "edited customer details", { target: label({ name, phone: c.phone }), targetId: c.id, detail: changes });
    refresh(c.id);
    return { ok: "Saved" };
  } catch (e) {
    return fail(e, "Could not save the details");
  }
}

export async function saveAdminNote(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard("customers");
    const c = await customerOf(fd);
    const note = String(fd.get("adminNote") ?? "").trim();
    if (note.length > 2000) return { error: "Keep the note under 2,000 characters" };
    await db.user.update({ where: { id: c.id }, data: { adminNote: note || null } });
    await logActivity(staff.phone, "customers", note ? "updated staff note" : "cleared staff note", { target: label(c), targetId: c.id, detail: note.slice(0, 200) });
    refresh(c.id);
    return { ok: note ? "Note saved" : "Note cleared" };
  } catch (e) {
    return fail(e, "Could not save the note");
  }
}

export async function setCustomerBlocked(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard("customers");
    const c = await customerOf(fd);
    const block = fd.get("block") === "1";
    if (block) {
      const reason = String(fd.get("reason") ?? "").trim();
      if (reason.length < 5) return { error: "Write a short reason (at least 5 characters) so other staff know why" };
      if (reason.length > 300) return { error: "Keep the reason under 300 characters" };
      await db.user.update({ where: { id: c.id }, data: { blocked: true, blockedReason: reason } });
      await logActivity(staff.phone, "customers", "blocked customer", { target: label(c), targetId: c.id, detail: reason });
      refresh(c.id);
      return { ok: "Customer blocked. They can't log in or place orders." };
    }
    if (!c.blocked) return { ok: "This customer isn't blocked" };
    await db.user.update({ where: { id: c.id }, data: { blocked: false, blockedReason: null } });
    await logActivity(staff.phone, "customers", "unblocked customer", { target: label(c), targetId: c.id, detail: c.blockedReason ? `Was blocked for: ${c.blockedReason}` : undefined });
    refresh(c.id);
    return { ok: "Customer unblocked" };
  } catch (e) {
    return fail(e, "Could not change the block");
  }
}

export async function adjustCustomerPoints(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard("customers");
    const c = await customerOf(fd);
    const raw = String(fd.get("points") ?? "").trim();
    const points = Number(raw);
    const note = String(fd.get("note") ?? "").trim();
    if (!raw || !Number.isInteger(points) || points === 0) return { error: "Enter a whole number of points, like 50 (or -20 to remove)" };
    if (Math.abs(points) > 100000) return { error: "That's too many points for one adjustment" };
    if (!note) return { error: "Add a reason, e.g. \"Goodwill for late delivery\"" };
    // Support staff: goodwill points count like a refund (1 point = ₹1), so the Support refund limit applies.
    if (points > 0) {
      const { refundLimitFor, refundLimitMessage } = await import("@/lib/orders/refundLimits");
      const cap = refundLimitFor(staff.role, await (await import("@/lib/core/settings")).getSettings());
      if (cap != null && points * 100 > cap) return { error: refundLimitMessage(cap, 0) };
    }
    const { pointsBalance } = await import("@/lib/marketing/loyalty");
    const balance = await pointsBalance(c.id);
    if (points < 0 && balance + points < 0) return { error: `They only have ${balance} points, so you can remove at most ${balance}` };
    const { getSettings } = await import("@/lib/core/settings");
    const s = await getSettings();
    await db.loyaltyEntry.create({
      data: { userId: c.id, points, type: "ADJUST", note: `${note.slice(0, 200)} (by ${staff.phone})`, expiresAt: points > 0 ? new Date(Date.now() + s.pointsExpiryDays * 86400000) : null },
    });
    await logActivity(staff.phone, "customers", points > 0 ? "added points" : "removed points", { target: label(c), targetId: c.id, detail: `${points > 0 ? "+" : ""}${points} points: ${note}` });
    refresh(c.id);
    return { ok: `${points > 0 ? "Added" : "Removed"} ${Math.abs(points)} points. New balance: ${balance + points}` };
  } catch (e) {
    return fail(e, "Could not adjust points");
  }
}
