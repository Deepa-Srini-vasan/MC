"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { mergeOrders, splitOrder, SplitError } from "@/lib/orders/orderSplit";
import type { FormResult } from "./orderActions";

async function guard() {
  const u = await requireStaff("orders");
  if (!u) throw new SplitError("You don't have access to this area");
  if (u.mustChangePassword) throw new SplitError("Set your own password first");
  return u;
}

const ID_RE = /^[a-z0-9]{8,40}$/i;
const fail = (e: unknown): FormResult => (e instanceof SplitError ? { error: e.message } : (console.error(e), { error: "Something went wrong. Please try again." }));
const rupees = (p: number) => `₹${(p / 100).toFixed(2)}`;

/** Fields move_<itemId> = units to move to a new order. */
export async function splitOrderAction(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  let to = "";
  try {
    const u = await guard();
    const id = String(fd.get("id") ?? "");
    if (!ID_RE.test(id)) return { error: "Unknown order" };
    const picks: Record<string, number> = {};
    for (const [k, v] of fd.entries()) {
      const m = k.match(/^move_([a-z0-9]{8,40})$/i);
      const raw = String(v).trim();
      if (m && raw) picks[m[1]] = Number(raw);
    }
    const r = await splitOrder(id, picks, u.phone);
    await logActivity(u.phone, "orders", "split order", { target: r.from, targetId: id, detail: `${r.units} unit${r.units === 1 ? "" : "s"} moved to ${r.number} (${rupees(r.childTotal)})` });
    revalidatePath(`/admin/orders/${id}`);
    revalidatePath("/admin/orders");
    to = `/admin/orders/${r.childId}?notice=${encodeURIComponent(`Split from ${r.from}. This new order has the moved items; ${r.from} keeps the rest and the shipping charges.`)}`;
  } catch (e) {
    return fail(e);
  }
  redirect(to);
}

/** Fields id (this order) and merge_<orderId> checkboxes; waive = keep only the highest shipping / COD fee. */
export async function mergeOrdersAction(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  let to = "";
  try {
    const u = await guard();
    const id = String(fd.get("id") ?? "");
    if (!ID_RE.test(id)) return { error: "Unknown order" };
    const ids = [id, ...[...fd.keys()].map((k) => k.match(/^merge_([a-z0-9]{8,40})$/i)?.[1]).filter((x): x is string => !!x)];
    if (ids.length < 2) return { error: "Tick at least one other order to merge with this one" };
    const r = await mergeOrders(ids, fd.get("waive") === "on", u.phone);
    await logActivity(u.phone, "orders", "merged orders", { target: r.number, targetId: r.targetId, detail: `${r.merged.join(", ")} merged in · total ${rupees(r.totalPaise)}${r.waivedPaise ? ` · ${rupees(r.waivedPaise)} fees waived` : ""}` });
    for (const x of ids) revalidatePath(`/admin/orders/${x}`);
    revalidatePath("/admin/orders");
    to = `/admin/orders/${r.targetId}?notice=${encodeURIComponent(`Merged ${r.merged.join(", ")} into this order. New total ${rupees(r.totalPaise)}${r.waivedPaise ? ` (${rupees(r.waivedPaise)} of extra fees waived)` : ""}. Tell the customer: they now get one parcel and pay once.`)}`;
  } catch (e) {
    return fail(e);
  }
  redirect(to);
}
