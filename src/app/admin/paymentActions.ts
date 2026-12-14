"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { logActivity } from "@/lib/audit";
import { rupees } from "@/lib/money";
import { razorpayEnabled, testPaymentsEnabled } from "@/lib/payments";
import { syncFromRazorpay } from "@/lib/razorpaySync";
import { parseOrderNumbers, reconcileSettlements, recordCodRemittance, simulateTestSettlement } from "@/lib/reconcile";
import { istStart } from "@/lib/reports";
import { AVG_COURIER_KEY } from "./(panel)/payments/profit/profit";

export type PayFormResult = { error?: string; ok?: string };

async function guard() {
  const u = await requireStaff("reports");
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

/** "1,234.50" or "₹1234" → paise; NaN when it isn't a number. */
const toPaise = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").replace(/[₹,\s]/g, "");
  if (!s || !/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return Math.round(Number(s) * 100);
};
const validDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));

function done() {
  revalidatePath("/admin/payments");
  revalidatePath("/admin/payments/profit");
}

export async function syncRazorpay(_prev: PayFormResult | undefined, fd: FormData): Promise<PayFormResult> {
  const u = await guard();
  if (!razorpayEnabled()) return { error: "Razorpay keys aren't set up, so there's nothing to sync." };
  const from = String(fd.get("from") ?? ""), to = String(fd.get("to") ?? "");
  const end = validDay(to) ? new Date(istStart(to).getTime() + 86_400_000) : new Date();
  const start = validDay(from) ? istStart(from) : new Date(end.getTime() - 7 * 86_400_000);
  try {
    const r = await syncFromRazorpay(start, end);
    await reconcileSettlements();
    const summary = `${r.payments} payments, ${r.refunds} refunds, ${r.settlements} payouts, ${r.linked} payout lines linked`;
    await logActivity(u.phone, "reports", "synced payments from Razorpay", { detail: `${summary}${r.errors.length ? ` · ${r.errors.length} problem(s)` : ""}` });
    done();
    if (r.errors.length) return { error: `Synced ${summary}, but some parts failed: ${r.errors.slice(0, 3).join(" · ")}` };
    return { ok: `Synced ${summary}. Only the last 31 days of the chosen period are fetched at a time.` };
  } catch (e) {
    console.error("razorpay sync failed", e);
    return { error: "Couldn't sync from Razorpay right now. Please try again in a few minutes." };
  }
}

export async function simulateSettlement(_prev: PayFormResult | undefined, fd: FormData): Promise<PayFormResult> {
  const u = await guard();
  if (!testPaymentsEnabled()) return { error: "Simulated payouts are only available in development without Razorpay keys." };
  try {
    const r = await simulateTestSettlement(fd.get("short") === "on" ? 100 : 0);
    await logActivity(u.phone, "reports", "simulated test payout", { target: r.settlement.settlementId, detail: `${r.count} lines, ${rupees(r.amountPaise, { decimals: true })}` });
    done();
    return { ok: `Created test payout ${r.settlement.settlementId} of ${rupees(r.amountPaise, { decimals: true })} covering ${r.count} line${r.count === 1 ? "" : "s"}.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function recheckSettlements(_prev?: PayFormResult, _fd?: FormData): Promise<PayFormResult> {
  const u = await guard();
  const r = await reconcileSettlements();
  await logActivity(u.phone, "reports", "re-checked payouts", { detail: `${r.checked} checked, ${r.mismatched} mismatched` });
  done();
  return { ok: `Checked ${r.checked} payout${r.checked === 1 ? "" : "s"}: ${r.mismatched ? `${r.mismatched} don't match` : "no mismatches"}.` };
}

export async function recordCodRemittanceAction(_prev: PayFormResult | undefined, fd: FormData): Promise<PayFormResult> {
  const u = await guard();
  const day = String(fd.get("date") ?? "");
  const amountPaise = toPaise(fd.get("amount"));
  const utr = String(fd.get("utr") ?? "").trim().slice(0, 40);
  const courier = String(fd.get("courier") ?? "").trim().slice(0, 60);
  const numbers = parseOrderNumbers(String(fd.get("orders") ?? ""));
  if (!validDay(day)) return { error: "Enter the date the money reached your bank" };
  if (istStart(day).getTime() > Date.now()) return { error: "The remittance date can't be in the future" };
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) return { error: "Enter the amount received in rupees, e.g. 12450.50" };
  if (utr.length < 4) return { error: "Enter the bank UTR / reference of the remittance" };
  try {
    const s = await recordCodRemittance({ date: new Date(`${day}T12:00:00+05:30`), amountPaise, utr, orderNumbers: numbers, courier, actor: u.phone });
    await logActivity(u.phone, "reports", "recorded COD remittance", { target: utr, targetId: s.id, detail: `${rupees(amountPaise, { decimals: true })} for ${numbers.join(", ")}` });
    done();
    revalidatePath("/admin/orders");
    return {
      ok: s.status === "MATCHED"
        ? `Recorded ${rupees(amountPaise, { decimals: true })} for ${numbers.length} order${numbers.length === 1 ? "" : "s"}. It matches the order totals.`
        : `Recorded, but it doesn't match: ${s.note}`,
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function saveCourierCost(_prev: PayFormResult | undefined, fd: FormData): Promise<PayFormResult> {
  const u = await guard();
  const raw = String(fd.get("avgCourier") ?? "").trim();
  if (!raw) {
    await db.setting.deleteMany({ where: { key: AVG_COURIER_KEY } });
    await logActivity(u.phone, "reports", "cleared average courier cost");
    done();
    return { ok: "Average courier cost cleared." };
  }
  const p = toPaise(raw);
  if (!Number.isFinite(p) || p > 100_000_00) return { error: "Enter the average courier cost per order in rupees, e.g. 65" };
  await db.setting.upsert({ where: { key: AVG_COURIER_KEY }, create: { key: AVG_COURIER_KEY, value: String(p) }, update: { value: String(p) } });
  await logActivity(u.phone, "reports", "set average courier cost", { detail: rupees(p, { decimals: true }) });
  done();
  return { ok: `Average courier cost set to ${rupees(p, { decimals: true })} per order.` };
}

/** Saves unit costs for many variants at once. Inputs are named cost_<variantId>; blank clears the cost. */
export async function saveVariantCosts(_prev: PayFormResult | undefined, fd: FormData): Promise<PayFormResult> {
  const u = await guard();
  const wanted = new Map<string, number | null>();
  const bad: string[] = [];
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith("cost_")) continue;
    const s = String(v).trim();
    if (!s) { wanted.set(k.slice(5), null); continue; }
    const p = toPaise(s);
    if (!Number.isFinite(p)) bad.push(s);
    else wanted.set(k.slice(5), p);
  }
  if (bad.length) return { error: `These aren't valid rupee amounts: ${bad.slice(0, 5).join(", ")}` };
  const variants = await db.variant.findMany({ where: { id: { in: [...wanted.keys()] } }, select: { id: true, sku: true, costPaise: true, pricePaise: true } });
  const changes = variants.filter((v) => wanted.get(v.id) !== v.costPaise);
  const overPrice = changes.filter((v) => (wanted.get(v.id) ?? 0) > v.pricePaise * 5);
  if (overPrice.length) return { error: `Cost looks too high (more than 5× the selling price) for ${overPrice.map((v) => v.sku).join(", ")}. Enter the cost per unit in rupees.` };
  for (const v of changes) await db.variant.update({ where: { id: v.id }, data: { costPaise: wanted.get(v.id) ?? null } });
  if (changes.length) {
    await logActivity(u.phone, "reports", "updated product costs", {
      detail: changes.map((v) => `${v.sku}: ${v.costPaise == null ? "—" : rupees(v.costPaise, { decimals: true })} → ${wanted.get(v.id) == null ? "—" : rupees(wanted.get(v.id)!, { decimals: true })}`).join("; "),
    });
  }
  done();
  return { ok: changes.length ? `Saved cost for ${changes.length} pack${changes.length === 1 ? "" : "s"}.` : "No costs changed." };
}
