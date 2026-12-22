"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { normalisePhone, requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { walletBalance } from "@/lib/payments/wallet";
import { closeDataRequest, createDataRequest, executeDeletion } from "@/lib/core/privacy";
import { blockText, DATA_REQUEST_TYPES, isDataRequestType } from "@/lib/core/privacyRules";

type Result = { error?: string; ok?: string } | undefined;

/** Privacy requests are in the "customers" area; running a deletion is for admins only. */
async function guard(adminOnly = false) {
  const u = await requireStaff("customers");
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  if (adminOnly && u.role !== "ADMIN") throw new Error("Only an admin can do this");
  return u;
}

const fail = (e: unknown, fallback: string): Result => ({ error: e instanceof Error ? e.message : fallback });
const refresh = (userId?: string | null) => {
  revalidatePath("/admin/customers/privacy");
  if (userId) revalidatePath(`/admin/customers/${userId}`);
};
const stamp = (phone: string) => `${new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 16).replace("T", " ")} ${phone}`;

async function requestOf(fd: FormData) {
  const id = String(fd.get("id") ?? "");
  const r = id ? await db.dataRequest.findUnique({ where: { id } }) : null;
  if (!r) throw new Error("Request not found");
  return r;
}

export async function addRequestNote(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard();
    const r = await requestOf(fd);
    const note = String(fd.get("note") ?? "").trim();
    if (note.length < 2 || note.length > 1000) return { error: "Write a note of 2 to 1,000 characters" };
    await db.dataRequest.update({ where: { id: r.id }, data: { staffNote: [r.staffNote, `${stamp(staff.phone)}: ${note}`].filter(Boolean).join("\n").slice(-4000) } });
    await logActivity(staff.phone, "customers", "added privacy request note", { target: r.number, targetId: r.id });
    refresh(r.userId);
    return { ok: "Note added" };
  } catch (e) {
    return fail(e, "Could not add the note");
  }
}

/** Marks a request done or rejects it, with a message that is sent to the person (required when rejecting). */
export async function closeRequest(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard();
    const op = String(fd.get("op") ?? "");
    if (op !== "done" && op !== "reject") return { error: "Choose done or reject" };
    const res = await closeDataRequest(String(fd.get("id") ?? ""), op, String(fd.get("message") ?? ""), staff.phone);
    if ("error" in res) return { error: res.error };
    const r = res.request;
    await logActivity(staff.phone, "customers", op === "done" ? "completed privacy request" : "rejected privacy request", {
      target: `${r.number} (${DATA_REQUEST_TYPES[r.type as keyof typeof DATA_REQUEST_TYPES] ?? r.type})`, targetId: r.id, detail: res.message || undefined,
    });
    refresh(r.userId);
    return { ok: op === "done" ? "Marked done" : "Rejected; the customer has been told" };
  } catch (e) {
    return fail(e, "Could not update the request");
  }
}

/** Staff record a request received by phone, email or in person (optionally linked to a customer). */
export async function recordRequest(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard();
    const type = String(fd.get("type") ?? "");
    if (!isDataRequestType(type) || type === "DELETION") return { error: "Choose a request type (record deletions from the customer's page)" };
    const rawPhone = String(fd.get("phone") ?? "").trim();
    const phone = rawPhone ? normalisePhone(rawPhone) : null;
    if (rawPhone && !phone) return { error: "Enter a valid 10-digit mobile number" };
    const email = String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 120) || null;
    const name = String(fd.get("name") ?? "").trim().slice(0, 80) || null;
    const message = String(fd.get("message") ?? "").trim();
    if (message.length < 5) return { error: "Describe the request" };
    const userIdField = String(fd.get("userId") ?? "") || null;
    const user = userIdField
      ? await db.user.findFirst({ where: { id: userIdField, role: "CUSTOMER" }, select: { id: true } })
      : phone ? await db.user.findFirst({ where: { phone, role: "CUSTOMER", deletedAt: null }, select: { id: true } }) : null;
    if (!user && !phone && !email) return { error: "Give the customer's mobile or email so we can reply" };
    const r = await createDataRequest({ type, source: "STAFF", userId: user?.id ?? null, name, phone, email, message, handledBy: staff.phone });
    await logActivity(staff.phone, "customers", "recorded privacy request", { target: r.number, targetId: r.id, detail: DATA_REQUEST_TYPES[type] });
    refresh(user?.id);
    return { ok: `Recorded as ${r.number}${user ? " and linked to the customer" : ""}` };
  } catch (e) {
    return fail(e, "Could not record the request");
  }
}

/**
 * Admin: delete (anonymise) a customer now, after the same checks the customer gets. Needs "DELETE"
 * typed, and an explicit tick for any wallet balance the customer has agreed (in writing) to give up.
 */
export async function deleteCustomerNow(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const staff = await guard(true);
    const id = String(fd.get("userId") ?? "");
    const user = id ? await db.user.findUnique({ where: { id }, select: { id: true, role: true, name: true, phone: true, deletedAt: true } }) : null;
    if (!user || user.role !== "CUSTOMER") return { error: "Customer not found" };
    if (user.deletedAt) return { error: "This account is already deleted" };
    if (String(fd.get("confirmText") ?? "").trim() !== "DELETE") return { error: "Type DELETE to confirm" };
    const waive = fd.get("waive") === "on" ? await walletBalance(user.id) : 0;
    const pending = await db.dataRequest.findFirst({ where: { userId: user.id, type: "DELETION", status: { in: ["OPEN", "SCHEDULED"] } }, orderBy: { createdAt: "desc" } });
    const res = await executeDeletion(user.id, { actor: staff.phone, requestId: pending?.id ?? null, walletWaivedPaise: Math.max(waive, pending?.walletWaivedPaise ?? 0) });
    if (!res.ok) return { error: `Can't delete yet: ${res.blocks.map(blockText).join("; ")}` };
    // The log names the request, not the person (their details are gone from the account now).
    await logActivity(staff.phone, "customers", "deleted customer account (privacy)", { target: res.number ?? "privacy request", targetId: user.id, detail: waive ? `Wallet balance given up by the customer: ₹${waive / 100}` : undefined });
    refresh(user.id);
    revalidatePath("/admin/customers");
    return { ok: `Account deleted (${res.number}). Orders and invoices are kept.` };
  } catch (e) {
    return fail(e, "Could not delete the account");
  }
}
