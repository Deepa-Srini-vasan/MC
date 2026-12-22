"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { readSession, normalisePhone } from "@/lib/auth/auth";
import { limitKey } from "@/lib/core/rateLimit";
import { customerCancelOrder, customerChangeAddress, type ShipAddress } from "@/lib/orders/orderSelfService";
import { getT } from "@/i18n/server";
import { addressSchema } from "../../account/addressSchema";

type Result = { error?: string; ok?: string } | undefined;

/** Session + per-customer rate limit shared by both actions. */
async function gate(): Promise<{ uid: string } | { error: string }> {
  const t = await getT();
  const s = await readSession();
  if (!s) return { error: t("order.self.err.login") };
  const wait = limitKey("orderSelfService", s.uid);
  if (wait) return { error: t("order.self.err.tooMany", { minutes: Math.max(1, Math.ceil(wait / 60)) }) };
  return { uid: s.uid };
}

async function errorText(code: string, number: string, uid: string) {
  const t = await getT();
  if (code === "STATE") {
    const o = await db.order.findFirst({ where: { number, userId: uid }, select: { shipState: true } });
    return t("order.self.err.STATE", { state: o?.shipState ?? "" });
  }
  return t.dyn(`order.self.err.${code}`, undefined, t("order.self.err.CLOSED"));
}

/** Customer cancels their own order (before packing). Redirects to the order page with the outcome. */
export async function cancelMyOrder(_prev: Result, fd: FormData): Promise<Result> {
  const g = await gate();
  if ("error" in g) return { error: g.error };
  const number = String(fd.get("number") ?? "").slice(0, 40);
  const r = await customerCancelOrder(g.uid, number, {
    reason: String(fd.get("reason") ?? ""),
    note: String(fd.get("note") ?? ""),
    refundTo: String(fd.get("refundTo") ?? "") || null,
  });
  if (!r.ok) return { error: await errorText(r.code, number, g.uid) };
  revalidatePath("/account");
  revalidatePath(`/order/${number}`);
  // Outcome code only (no personal data in the URL); the page reads the amount from the order.
  redirect(`/order/${encodeURIComponent(number)}?done=${r.outcome.toLowerCase()}`);
}

/**
 * Customer changes the delivery address: a saved address (addressId) or a new one typed in, checked
 * like the address book. Same state, serviceable pincode, same delivery charge (src/lib/orders/orderSelfService.ts).
 */
export async function changeMyOrderAddress(_prev: Result, fd: FormData): Promise<Result> {
  const g = await gate();
  if ("error" in g) return { error: g.error };
  const t = await getT();
  const number = String(fd.get("number") ?? "").slice(0, 40);
  const addressId = String(fd.get("addressId") ?? "");
  let a: ShipAddress;
  if (addressId) {
    const saved = await db.address.findFirst({ where: { id: addressId, userId: g.uid } });
    if (!saved) return { error: t("account.errors.addressNotFound") };
    a = { name: saved.name, phone: saved.phone, line1: saved.line1, line2: saved.line2, city: saved.city, state: saved.state, pincode: saved.pincode };
  } else {
    const parsed = addressSchema(t).safeParse(Object.fromEntries(fd.entries()));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? t("account.errors.checkAddress") };
    const phone = normalisePhone(parsed.data.phone);
    if (!phone) return { error: t("account.errors.mobile") };
    a = { ...parsed.data, line2: parsed.data.line2 || null, phone };
  }
  const r = await customerChangeAddress(g.uid, number, a);
  if (!r.ok) return { error: await errorText(r.code, number, g.uid) };
  revalidatePath(`/order/${number}`);
  redirect(`/order/${encodeURIComponent(number)}?done=address`);
}
