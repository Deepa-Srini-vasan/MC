"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { ApprovalError, approveChange, closeChange } from "@/lib/catalog/productApproval";
import { RECS_TAG } from "@/lib/catalog/recommendations";

type Result = { error?: string; ok?: string };
const ID = /^[a-z0-9]{8,40}$/i;

async function staff() {
  const u = await requireStaff("products");
  if (!u) throw new ApprovalError("You don't have access to products");
  if (u.mustChangePassword) throw new ApprovalError("Set your own password first");
  return u;
}
const fail = (e: unknown): Result => (e instanceof ApprovalError ? { error: e.message } : (console.error(e), { error: "Something went wrong. Please try again." }));
function refresh(productId: string, slug: string) {
  revalidatePath("/admin/products/approvals");
  revalidatePath("/admin/products");
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath(`/p/${slug}`);
  revalidatePath("/", "layout");
  revalidateTag(RECS_TAG);
}

/** Field "decision": approve | reject | withdraw. Approving and rejecting: admins only; withdrawing: the person who asked. */
export async function decideProductChange(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await staff();
    const id = String(fd.get("id") ?? "");
    const decision = String(fd.get("decision") ?? "");
    if (!ID.test(id)) return { error: "Unknown request" };
    if (decision === "approve") {
      if (u.role !== "ADMIN") return { error: "Only admins can approve product changes" };
      const r = await approveChange(id, u.phone);
      await logActivity(u.phone, "products", "approved product change", { target: r.product.name, targetId: r.productId, detail: `${r.summary} (asked by ${r.submittedBy})` });
      refresh(r.productId, r.product.slug);
      return { ok: "Approved: the change is live." };
    }
    if (decision === "reject") {
      if (u.role !== "ADMIN") return { error: "Only admins can reject product changes" };
      const note = String(fd.get("note") ?? "").trim().slice(0, 300);
      if (note.length < 3) return { error: "Say briefly why, so the person who asked can fix it" };
      const r = await closeChange(id, u.phone, "REJECTED", note);
      await logActivity(u.phone, "products", "rejected product change", { target: r.product.name, targetId: r.productId, detail: `${r.summary} · ${note}` });
      refresh(r.productId, r.product.slug);
      return { ok: "Rejected. Nothing changed on the store." };
    }
    if (decision === "withdraw") {
      const r = await closeChange(id, u.phone, "WITHDRAWN", null);
      await logActivity(u.phone, "products", "withdrew product change", { target: r.product.name, targetId: r.productId, detail: r.summary });
      refresh(r.productId, r.product.slug);
      return { ok: "Withdrawn." };
    }
    return { error: "Unknown decision" };
  } catch (e) {
    return fail(e);
  }
}
