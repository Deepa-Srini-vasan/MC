"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { canSend } from "@/lib/marketing/campaigns";
import { rupees } from "@/lib/core/money";
import { newStatsToken, recordAffiliatePayout, syncAffiliateCommissions } from "@/lib/marketing/affiliates";
import { AFFILIATE_CODE_RE, MAX_COMMISSION_PCT, cleanCode } from "@/lib/marketing/affiliateRules";

export type AffResult = { error?: string; message?: string; ok?: boolean; at?: number; id?: string } | undefined;

/** Viewing needs Customers access; adding, changing and paying partners needs an admin or manager. */
async function guard() {
  const u = await requireStaff("customers");
  if (!u) throw new Error("You don't have access to affiliates");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  if (!canSend(u.role)) throw new Error("Only admins and managers can change affiliates or record payouts.");
  return u;
}

const refresh = (id?: string) => {
  revalidatePath("/admin/affiliates");
  if (id) revalidatePath(`/admin/affiliates/${id}`);
};

const opt = (max: number) => z.string().trim().max(max).transform((v) => v || null);
const Base = z.object({
  name: z.string().trim().min(2, "Enter the partner's name").max(80),
  handle: opt(80),
  phone: z.string().trim().transform((v) => v.replace(/\D/g, "").slice(-10)).refine((v) => !v || /^[6-9]\d{9}$/.test(v), "Mobile must be a 10-digit Indian number").transform((v) => v || null),
  email: z.string().trim().max(120).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v), "Check the email address").transform((v) => v || null),
  commissionPct: z.coerce.number({ message: "Enter the commission %" }).min(0, "Commission can't be negative").max(MAX_COMMISSION_PCT, `Commission can be at most ${MAX_COMMISSION_PCT}%`),
  payoutDetails: opt(300),
  notes: opt(1000),
});
const Discount = z.object({
  discountType: z.enum(["PERCENT", "FLAT"]),
  discountValue: z.coerce.number({ message: "Enter the customer's discount" }).positive("The customer's discount must be more than 0"),
  minOrder: z.coerce.number().min(0).default(0),
  maxDiscount: z.string().trim().transform((v) => (v ? Math.round(Number(v) * 100) : null)).refine((v) => v === null || (Number.isFinite(v) && v > 0), "Max discount must be more than ₹0, or blank"),
});

const read = (fd: FormData, keys: string[]) => Object.fromEntries(keys.map((k) => [k, String(fd.get(k) ?? "")]));
const fail = (e: unknown): AffResult => ({ error: e instanceof Error ? e.message : "Something went wrong" });

function couponData(d: z.infer<typeof Discount>, name: string) {
  const value = d.discountType === "PERCENT" ? Math.round(d.discountValue) : Math.round(d.discountValue * 100);
  if (d.discountType === "PERCENT" && (value < 1 || value > 90)) throw new Error("Percent off must be a whole number from 1 to 90");
  const minOrderPaise = Math.round(d.minOrder * 100);
  if (d.discountType === "FLAT" && minOrderPaise > 0 && value >= minOrderPaise) throw new Error("A flat discount must be less than the minimum order value");
  const off = d.discountType === "PERCENT" ? `${value}% off` : `${rupees(value)} off`;
  return { type: d.discountType, value, minOrderPaise, maxDiscountPaise: d.discountType === "PERCENT" ? d.maxDiscount : null, description: `${off} with ${name}'s code` };
}

export async function createAffiliate(_: AffResult, fd: FormData): Promise<AffResult> {
  try {
    const u = await guard();
    const b = Base.safeParse(read(fd, ["name", "handle", "phone", "email", "commissionPct", "payoutDetails", "notes"]));
    if (!b.success) return { error: b.error.issues[0]?.message };
    const d = Discount.safeParse(read(fd, ["discountType", "discountValue", "minOrder", "maxDiscount"]));
    if (!d.success) return { error: d.error.issues[0]?.message };
    const code = cleanCode(String(fd.get("code") ?? ""));
    if (!AFFILIATE_CODE_RE.test(code)) return { error: "The code must be 4–20 letters or numbers, e.g. PRIYA10" };
    if (await db.coupon.findUnique({ where: { code } })) return { error: `The code ${code} is already used by another coupon. Pick a different one.` };
    const c = couponData(d.data, b.data.name);
    const a = await db.$transaction(async (tx) => {
      const coupon = await tx.coupon.create({ data: { code, ...c } });
      return tx.affiliate.create({ data: { ...b.data, couponId: coupon.id, statsToken: newStatsToken(), createdBy: u.phone } });
    });
    await logActivity(u.phone, "customers", "added an affiliate", { target: b.data.name, targetId: a.id, detail: `${code}, ${b.data.commissionPct}% commission` });
    refresh();
    return { ok: true, at: Date.now(), id: a.id, message: "Partner added." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateAffiliate(_: AffResult, fd: FormData): Promise<AffResult> {
  try {
    const u = await guard();
    const id = String(fd.get("id") ?? "");
    const cur = await db.affiliate.findUnique({ where: { id }, include: { coupon: true } });
    if (!cur) return { error: "Partner not found" };
    const b = Base.safeParse(read(fd, ["name", "handle", "phone", "email", "commissionPct", "payoutDetails", "notes"]));
    if (!b.success) return { error: b.error.issues[0]?.message };
    const d = Discount.safeParse(read(fd, ["discountType", "discountValue", "minOrder", "maxDiscount"]));
    if (!d.success) return { error: d.error.issues[0]?.message };
    const c = couponData(d.data, b.data.name);
    const isActive = fd.get("isActive") === "on";
    await db.$transaction([
      db.affiliate.update({ where: { id }, data: { ...b.data, isActive } }),
      // Turning a partner off also stops their code giving a discount.
      db.coupon.update({ where: { id: cur.couponId }, data: { ...c, isActive } }),
    ]);
    const changed = [cur.commissionPct !== b.data.commissionPct && `commission ${cur.commissionPct}% → ${b.data.commissionPct}%`, cur.isActive !== isActive && (isActive ? "turned on" : "turned off")].filter(Boolean).join(", ");
    await logActivity(u.phone, "customers", "edited an affiliate", { target: b.data.name, targetId: id, detail: changed || undefined });
    refresh(id);
    return { ok: true, at: Date.now(), message: cur.commissionPct !== b.data.commissionPct ? "Saved. The new commission applies to new orders; existing ones keep their rate." : "Saved." };
  } catch (e) {
    return fail(e);
  }
}

export async function payAffiliate(_: AffResult, fd: FormData): Promise<AffResult> {
  try {
    const u = await guard();
    const id = String(fd.get("id") ?? "");
    const reference = String(fd.get("reference") ?? "").trim().slice(0, 80) || null;
    const note = String(fd.get("note") ?? "").trim().slice(0, 300) || null;
    if (!reference) return { error: "Enter the UPI or bank transfer reference, so the payment can be traced." };
    const r = await recordAffiliatePayout(id, u.phone, reference, note);
    if (!r) return { error: "Nothing is owed right now." };
    const a = await db.affiliate.findUnique({ where: { id }, select: { name: true } });
    await logActivity(u.phone, "customers", "recorded an affiliate payout", { target: a?.name, targetId: id, detail: `${rupees(r.payout.amountPaise, { decimals: true })} for ${r.count} order(s), ref ${reference}` });
    refresh(id);
    return { ok: true, at: Date.now(), message: `Payout of ${rupees(r.payout.amountPaise, { decimals: true })} recorded for ${r.count} order${r.count === 1 ? "" : "s"}.` };
  } catch (e) {
    return fail(e);
  }
}

/** Don't count one order (e.g. a fake or self-referred order). Only unpaid commissions. */
export async function voidCommission(fd: FormData) {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  const reason = String(fd.get("reason") ?? "").trim().slice(0, 120) || "Not counted by staff";
  const c = await db.affiliateCommission.findUnique({ where: { id }, select: { affiliateId: true, orderNumber: true, status: true } });
  if (!c || !["PENDING", "APPROVED"].includes(c.status)) return;
  await db.affiliateCommission.updateMany({ where: { id, status: { in: ["PENDING", "APPROVED"] } }, data: { status: "VOID", amountPaise: 0, voidReason: reason } });
  await logActivity(u.phone, "customers", "voided an affiliate commission", { target: c.orderNumber, targetId: c.affiliateId, detail: reason });
  refresh(c.affiliateId);
}

/** New private stats link (the old one stops working). */
export async function resetPartnerLink(fd: FormData) {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  await db.affiliate.update({ where: { id }, data: { statsToken: newStatsToken() } });
  await logActivity(u.phone, "customers", "changed an affiliate's stats link", { targetId: id });
  refresh(id);
}

/** Runs the hourly commission update now. */
export async function syncAffiliatesNow() {
  await guard();
  await syncAffiliateCommissions();
  refresh();
}
