"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { rupees } from "@/lib/core/money";
import { RULE_LIMITS, parseMatches, type ShippingRuleKind } from "@/lib/shipping/shippingRuleMatch";
import type { FormResult } from "./setupActions";

/** Location-based shipping rules (Admin → Shipping). Same access as Settings; every change goes to the Activity log. */
async function guard() {
  const u = await requireStaff("settings");
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

const rupeesToPaise = (v: FormDataEntryValue | null) => {
  const t = String(v ?? "").trim().replace(/,/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
};

const describe = (r: { kind: string; matches: string; feePaise: number; freeAbovePaise: number | null; codOff: boolean; noDelivery?: boolean; active: boolean; expressFeePaise?: number | null; expressEtaDays?: number | null }) =>
  `${r.kind === "PINCODE" ? "pincodes" : "states"} ${r.matches.split("\n").slice(0, 6).join(", ")}${r.matches.split("\n").length > 6 ? "…" : ""}; fee ${rupees(r.feePaise)}; free ${r.freeAbovePaise === null ? "at the usual value" : `from ${rupees(r.freeAbovePaise)}`}; COD ${r.codOff ? "off" : "on"}${r.expressFeePaise != null ? `; express +${rupees(r.expressFeePaise)}${r.expressEtaDays ? ` (${r.expressEtaDays} d)` : ""}` : ""}${r.noDelivery ? "; NO DELIVERY" : ""}${r.active ? "" : "; paused"}`;

const refresh = () => revalidatePath("/admin/shipping");

export async function saveShippingRule(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  const name = String(fd.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, RULE_LIMITS.nameMax);
  if (name.length < 2) return { error: "Give the rule a name, e.g. North-east." };
  const kind = String(fd.get("kind") ?? "") as ShippingRuleKind;
  if (kind !== "PINCODE" && kind !== "STATE") return { error: "Choose pincodes or states." };
  // States come from checkboxes, pincodes from a text box.
  const raw = kind === "STATE" ? fd.getAll("states").map(String).join("\n") : String(fd.get("pincodes") ?? "").slice(0, 10_000);
  const parsed = parseMatches(kind, raw);
  if (!parsed.ok) return { error: parsed.error };
  const feePaise = rupeesToPaise(fd.get("fee"));
  if (feePaise === null || Number.isNaN(feePaise) || feePaise > RULE_LIMITS.maxFeePaise) return { error: `Enter the delivery fee in rupees (0 to ${rupees(RULE_LIMITS.maxFeePaise)}).` };
  const freeAbovePaise = rupeesToPaise(fd.get("freeAbove"));
  if (Number.isNaN(freeAbovePaise) || (freeAbovePaise !== null && freeAbovePaise > 10_000_000)) return { error: "Free delivery from: leave it empty for the usual value, or enter rupees." };
  const expressFeePaise = rupeesToPaise(fd.get("expressFee"));
  if (Number.isNaN(expressFeePaise) || (expressFeePaise !== null && expressFeePaise > RULE_LIMITS.maxFeePaise)) return { error: `Express fee: leave it empty for no express, or enter rupees (0 to ${rupees(RULE_LIMITS.maxFeePaise)}).` };
  const daysRaw = String(fd.get("expressDays") ?? "").trim();
  const expressEtaDays = expressFeePaise === null || !daysRaw ? null : Number(daysRaw);
  if (expressEtaDays !== null && !(Number.isInteger(expressEtaDays) && expressEtaDays >= 1 && expressEtaDays <= 10)) return { error: "Express days: a whole number from 1 to 10." };
  const data = { name, kind, matches: parsed.entries.join("\n"), feePaise, freeAbovePaise, codOff: fd.get("codOff") === "on", noDelivery: fd.get("noDelivery") === "on", active: fd.get("active") === "on", expressFeePaise, expressEtaDays };

  if (id) {
    const before = await db.shippingRule.findUnique({ where: { id } });
    if (!before) return { error: "This rule no longer exists. Reload the page." };
    await db.shippingRule.update({ where: { id }, data });
    await logActivity(u.phone, "shipping", "changed a shipping rule", { target: name, targetId: id, detail: describe(data) });
    refresh();
    return { ok: `Saved “${name}”.` };
  }
  if ((await db.shippingRule.count()) >= RULE_LIMITS.maxRules) return { error: `At most ${RULE_LIMITS.maxRules} rules.` };
  const r = await db.shippingRule.create({ data });
  await logActivity(u.phone, "shipping", "added a shipping rule", { target: name, targetId: r.id, detail: describe(data) });
  refresh();
  return { ok: `Added “${name}”. It applies to new orders and carts from now on.` };
}

export async function deleteShippingRule(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  const r = await db.shippingRule.delete({ where: { id } }).catch(() => null);
  if (!r) return { error: "Already deleted." };
  await logActivity(u.phone, "shipping", "deleted a shipping rule", { target: r.name, targetId: id, detail: describe(r) });
  refresh();
  return { ok: `Deleted “${r.name}”.` };
}
