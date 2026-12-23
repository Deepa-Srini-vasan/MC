"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { requireStaff, normalisePhone } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { BANNER_COLORS, CONTENT_KEYS, contentKey, getStoreContent, isSafeLink, GA4_ID_RE, PIXEL_ID_RE, type StoreContent, GRIEVANCE_KEYS, grievanceKey, getGrievanceOfficer, type GrievanceOfficer, LEGAL_DEFAULTS, LEGAL_KEYS, legalKey, type StoreLegal, FSSAI_RE, IFSC_RE, BANK_ACCOUNT_RE } from "@/lib/content/storeContent";
import { validateGstin } from "@/lib/finance/gstin";
import { ORDER_ALERT_KEYS, getOrderAlertSettings, sendNewOrderAlert } from "@/lib/orders/orderAlerts";
import { parseAlertRecipients } from "@/lib/orders/orderAlertRules";

export type FormResult = { error?: string; ok?: string } | undefined;

async function guard(area: string) {
  const u = await requireStaff(area);
  if (!u) throw new Error("You don't have access to this area");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

/* ---------- Shipping & pincodes ---------- */

const ZONES = ["LOCAL", "REGIONAL", "NATIONAL"] as const;

const PREFIX_RE = /^[1-9]\d{2}$/;
const prefixError = (p: string) => `“${p}” isn't a valid pincode start. Use the first 3 digits of a pincode, e.g. 637.`;

function readZoneRules(fd: FormData): { zone: string; codAllowed: boolean; etaDays: number } | string {
  const zone = String(fd.get("zone") ?? "");
  if (!(ZONES as readonly string[]).includes(zone)) return "Choose a zone: local, regional or national.";
  const etaDays = Number(fd.get("etaDays"));
  if (!Number.isInteger(etaDays) || etaDays < 1 || etaDays > 15) return "Delivery days must be a whole number from 1 to 15.";
  return { zone, codAllowed: fd.get("codAllowed") === "on", etaDays };
}

const describe = (r: { zone: string; codAllowed: boolean; etaDays: number }) =>
  `${r.zone.toLowerCase()}, ${r.etaDays} day${r.etaDays === 1 ? "" : "s"}, COD ${r.codAllowed ? "on" : "off"}`;

function revalidateShipping() {
  revalidatePath("/admin/shipping");
}

export async function savePincodePrefix(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const prefix = String(fd.get("prefix") ?? "").trim();
  const isEdit = fd.get("mode") === "edit";
  if (!PREFIX_RE.test(prefix)) return { error: prefixError(prefix) };
  const rules = readZoneRules(fd);
  if (typeof rules === "string") return { error: rules };

  const existing = await db.serviceable.findUnique({ where: { pincodePrefix: prefix } });
  if (!isEdit && existing) return { error: `${prefix} is already in the list. Edit it there instead.` };
  if (isEdit && !existing) return { error: `${prefix} was removed by someone else. Add it again if needed.` };

  await db.serviceable.upsert({ where: { pincodePrefix: prefix }, update: rules, create: { pincodePrefix: prefix, ...rules } });
  await logActivity(u.phone, "shipping", isEdit ? "updated pincode area" : "added pincode area", {
    target: prefix,
    detail: isEdit && existing ? `${describe(existing)} → ${describe(rules)}` : describe(rules),
  });
  revalidateShipping();
  return { ok: isEdit ? `Saved ${prefix}.` : `Added ${prefix}xxx (${describe(rules)}).` };
}

export async function bulkAddPincodePrefixes(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const raw = String(fd.get("prefixes") ?? "");
  const tokens = raw.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0) return { error: "Paste at least one 3-digit pincode start, e.g. 637, 638, 641." };
  if (tokens.length > 500) return { error: "That's more than 500 entries. Add them in smaller batches." };
  const invalid = tokens.filter((t) => !PREFIX_RE.test(t));
  if (invalid.length) return { error: `These aren't 3-digit pincode starts: ${invalid.slice(0, 10).join(", ")}${invalid.length > 10 ? "…" : ""}. Nothing was saved.` };
  const rules = readZoneRules(fd);
  if (typeof rules === "string") return { error: rules };
  const overwrite = fd.get("overwrite") === "on";

  const prefixes = [...new Set(tokens)];
  const existing = new Set(
    (await db.serviceable.findMany({ where: { pincodePrefix: { in: prefixes } }, select: { pincodePrefix: true } })).map((r) => r.pincodePrefix),
  );
  const toCreate = prefixes.filter((p) => !existing.has(p));
  const toUpdate = overwrite ? prefixes.filter((p) => existing.has(p)) : [];
  const skipped = overwrite ? [] : prefixes.filter((p) => existing.has(p));

  await db.$transaction([
    ...toCreate.map((p) => db.serviceable.create({ data: { pincodePrefix: p, ...rules } })),
    ...toUpdate.map((p) => db.serviceable.update({ where: { pincodePrefix: p }, data: rules })),
  ]);
  if (toCreate.length || toUpdate.length) {
    await logActivity(u.phone, "shipping", "bulk added pincode areas", {
      target: `${toCreate.length + toUpdate.length} prefixes`,
      detail: `${describe(rules)}. Added: ${toCreate.join(", ") || "none"}. Updated: ${toUpdate.join(", ") || "none"}.`,
    });
  }
  revalidateShipping();
  const parts = [`Added ${toCreate.length}`];
  if (overwrite) parts.push(`updated ${toUpdate.length}`);
  if (skipped.length) parts.push(`skipped ${skipped.length} already in the list (${skipped.slice(0, 10).join(", ")}${skipped.length > 10 ? "…" : ""}) — tick “Overwrite” to change them`);
  return { ok: parts.join(", ") + "." };
}

export async function deletePincodePrefix(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const prefix = String(fd.get("prefix") ?? "").trim();
  if (!PREFIX_RE.test(prefix)) return { error: prefixError(prefix) };
  const existing = await db.serviceable.findUnique({ where: { pincodePrefix: prefix } });
  if (!existing) return { ok: `${prefix} was already removed.` };
  await db.serviceable.delete({ where: { pincodePrefix: prefix } });
  await logActivity(u.phone, "shipping", "removed pincode area", { target: prefix, detail: `Was ${describe(existing)}` });
  revalidateShipping();
  return { ok: `Removed ${prefix}. Pincodes starting ${prefix} now use the national default.` };
}

/* ---------- Store info & announcement bar ---------- */

const contentSchema = z.object({
  phone: z
    .string()
    .trim()
    .max(20)
    .refine((v) => !v || (/^[+\d][\d\s()-]*$/.test(v) && /^\d{10,13}$/.test(v.replace(/\D/g, ""))), "Store phone should be 10–13 digits, e.g. +91 98765 43210 or 04288 123456."),
  whatsapp: z
    .string()
    .trim()
    .refine((v) => !v || normalisePhone(v) !== null, "WhatsApp number should be a 10-digit Indian mobile number starting with 6, 7, 8 or 9."),
  email: z.union([z.literal(""), z.string().trim().max(120).pipe(z.email("Support email doesn't look right, e.g. hello@milletsclub.in"))]),
  address: z.string().trim().max(160, "Keep the address under 160 characters."),
  hours: z.string().trim().max(80, "Keep support hours under 80 characters."),
  bannerText: z.string().trim().max(140, "Keep the announcement under 140 characters so it fits on a phone."),
  bannerLink: z
    .string()
    .trim()
    .max(300)
    .refine(isSafeLink, "Banner link must be a page on this site starting with / (e.g. /c/all) or a full https:// address."),
  bannerColor: z.enum(Object.keys(BANNER_COLORS) as [keyof typeof BANNER_COLORS, ...(keyof typeof BANNER_COLORS)[]], "Choose a banner colour."),
  ga4Id: z.string().trim().toUpperCase().refine((v) => !v || GA4_ID_RE.test(v), "Google Analytics id should look like G-ABC123XYZ (the GA4 measurement id, not a UA- id)."),
  metaPixelId: z.string().trim().refine((v) => !v || PIXEL_ID_RE.test(v), "Meta Pixel id should be digits only, e.g. 123456789012345."),
});

const LABELS: Record<keyof StoreContent, string> = {
  phone: "phone", whatsapp: "WhatsApp", email: "email", address: "address", hours: "support hours",
  bannerOn: "banner on/off", bannerText: "banner text", bannerLink: "banner link", bannerColor: "banner colour",
  trackingOn: "tracking on/off", ga4Id: "Google Analytics id", metaPixelId: "Meta Pixel id",
};

export async function saveStoreContent(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const parsed = contentSchema.safeParse({
    phone: String(fd.get("phone") ?? ""),
    whatsapp: String(fd.get("whatsapp") ?? ""),
    email: String(fd.get("email") ?? ""),
    address: String(fd.get("address") ?? ""),
    hours: String(fd.get("hours") ?? ""),
    bannerText: String(fd.get("bannerText") ?? ""),
    bannerLink: String(fd.get("bannerLink") ?? ""),
    bannerColor: String(fd.get("bannerColor") ?? "grain"),
    ga4Id: String(fd.get("ga4Id") ?? ""),
    metaPixelId: String(fd.get("metaPixelId") ?? ""),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Please check the form." };
  const bannerOn = fd.get("bannerOn") === "on";
  if (bannerOn && !parsed.data.bannerText) return { error: "Add the announcement text, or switch the banner off." };
  const trackingOn = fd.get("trackingOn") === "on";
  if (trackingOn && !parsed.data.ga4Id && !parsed.data.metaPixelId) return { error: "Add a Google Analytics or Meta Pixel id, or switch tracking off." };

  const values: Record<keyof StoreContent, string> = {
    ...parsed.data,
    whatsapp: parsed.data.whatsapp ? normalisePhone(parsed.data.whatsapp)! : "",
    email: parsed.data.email.toLowerCase(),
    bannerOn: bannerOn ? "1" : "0",
    trackingOn: trackingOn ? "1" : "0",
  };

  const before = await getStoreContent();
  const changed = CONTENT_KEYS.filter((k) => {
    const old = k === "bannerOn" || k === "trackingOn" ? (before[k] ? "1" : "0") : String(before[k]);
    return old !== values[k];
  });

  await db.$transaction(
    CONTENT_KEYS.map((k) => {
      const key = contentKey(k);
      return db.setting.upsert({ where: { key }, update: { value: values[k] }, create: { key, value: values[k] } });
    }),
  );
  if (changed.length) {
    await logActivity(u.phone, "content", "updated store info", {
      target: "Store info & banner",
      detail: `Changed: ${changed.map((k) => LABELS[k]).join(", ")}${changed.includes("bannerOn") ? ` (banner now ${bannerOn ? "on" : "off"})` : ""}${changed.includes("trackingOn") ? ` (tracking now ${trackingOn ? "on" : "off"})` : ""}`,
    });
  }
  revalidatePath("/", "layout");
  revalidatePath("/admin/content");
  return { ok: changed.length ? "Saved. The storefront now shows the new details." : "No changes to save." };
}

/* ---------- Grievance officer (privacy policy, /privacy-request, footer) ---------- */

const grievanceSchema = z.object({
  name: z.string().trim().max(80, "Keep the name under 80 characters."),
  designation: z.string().trim().max(80, "Keep the designation under 80 characters."),
  email: z.union([z.literal(""), z.string().trim().max(120).pipe(z.email("Grievance officer email doesn't look right."))]),
  phone: z.string().trim().max(20).refine((v) => !v || /^\d{10,13}$/.test(v.replace(/[^\d]/g, "")), "Phone should be 10–13 digits, e.g. +91 98765 43210."),
  address: z.string().trim().max(200, "Keep the address under 200 characters."),
  hours: z.string().trim().max(80, "Keep the hours under 80 characters."),
});

export async function saveGrievanceOfficer(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const parsed = grievanceSchema.safeParse(Object.fromEntries(GRIEVANCE_KEYS.map((k) => [k, String(fd.get(k) ?? "")])));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Please check the form." };
  const v: GrievanceOfficer = { ...parsed.data, email: parsed.data.email.toLowerCase() };
  if (v.name && !v.email && !v.phone) return { error: "Add an email or phone for the grievance officer, so people can reach them." };
  const before = await getGrievanceOfficer();
  const changed = GRIEVANCE_KEYS.filter((k) => before[k] !== v[k]);
  if (!changed.length) return { ok: "No changes to save." };
  await db.$transaction(GRIEVANCE_KEYS.map((k) => db.setting.upsert({ where: { key: grievanceKey(k) }, update: { value: v[k] }, create: { key: grievanceKey(k), value: v[k] } })));
  await logActivity(u.phone, "content", "updated grievance officer", { target: "Store info & banner", detail: `Changed: ${changed.join(", ")}` });
  revalidatePath("/", "layout");
  revalidatePath("/admin/content");
  return { ok: "Saved. The privacy policy, footer and privacy request page show the new details." };
}

/* ---------- New-order alerts to staff (src/lib/orders/orderAlerts.ts) ---------- */

export async function saveOrderAlerts(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const on = fd.get("on") === "on";
  const parsed = parseAlertRecipients(String(fd.get("phones") ?? ""), String(fd.get("emails") ?? ""));
  if ("error" in parsed) return { error: parsed.error };
  if (on && !parsed.phones.length && !parsed.emails.length) return { error: "Add at least one WhatsApp number or email to send alerts to, or switch alerts off." };
  const before = await getOrderAlertSettings();
  const values = { [ORDER_ALERT_KEYS.on]: on ? "1" : "0", [ORDER_ALERT_KEYS.phones]: parsed.phones.join("\n"), [ORDER_ALERT_KEYS.emails]: parsed.emails.join("\n") };
  await db.$transaction(Object.entries(values).map(([key, value]) => db.setting.upsert({ where: { key }, update: { value }, create: { key, value } })));
  const changed = [before.on !== on && (on ? "switched on" : "switched off"), before.phones.join() !== parsed.phones.join() && "WhatsApp numbers", before.emails.join() !== parsed.emails.join() && "emails"].filter(Boolean);
  if (changed.length) await logActivity(u.phone, "settings", "updated new-order alerts", { target: "Store info & banner", detail: changed.join(", ") });
  revalidatePath("/admin/content");
  if (fd.get("test") === "1") {
    if (!on) return { error: "Saved. Switch alerts on to send a test." };
    const last = await db.order.findFirst({ where: { status: { not: "PENDING_PAYMENT" } }, orderBy: { createdAt: "desc" }, select: { id: true, number: true } });
    if (!last) return { error: "Saved. There's no order yet to send as a test." };
    const r = await sendNewOrderAlert(last.id);
    return { ok: `Saved. Sent order ${last.number} as a test to ${r.sent} recipient${r.sent === 1 ? "" : "s"}. Check Admin → Messages sent.` };
  }
  return { ok: on ? "Saved. Staff will be alerted when an order is placed." : "Saved. New-order alerts are off." };
}

/* ---------- Legal numbers and bank account (invoices, footer, product pages, B2B bank transfer) ---------- */

export async function saveStoreLegal(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const u = await guard("settings");
  const raw = (k: (typeof LEGAL_KEYS)[number]) => String(fd.get(k) ?? "").trim();
  const v: StoreLegal = {
    gstin: raw("gstin").toUpperCase().replace(/\s+/g, ""),
    fssai: raw("fssai").replace(/\s+/g, ""),
    bankAccountName: raw("bankAccountName").slice(0, 120),
    bankAccount: raw("bankAccount").replace(/\s+/g, ""),
    bankIfsc: raw("bankIfsc").toUpperCase().replace(/\s+/g, ""),
    bankName: raw("bankName").slice(0, 120),
  };
  if (v.gstin) {
    const g = validateGstin(v.gstin);
    if (!g.ok) return { error: `GSTIN: ${g.error}.` };
  }
  if (v.fssai && !FSSAI_RE.test(v.fssai)) return { error: "FSSAI number should be 14 digits." };
  if (v.bankAccount && !BANK_ACCOUNT_RE.test(v.bankAccount)) return { error: "Bank account number should be 9 to 18 digits." };
  if (v.bankIfsc && !IFSC_RE.test(v.bankIfsc)) return { error: "IFSC should be 11 characters, like SBIN0001234." };
  const bankParts = [v.bankAccount, v.bankIfsc, v.bankName].filter(Boolean).length;
  if (bankParts > 0 && bankParts < 3) return { error: "Fill in the account number, IFSC and bank name together, or leave all three blank." };
  const stored = new Map((await db.setting.findMany({ where: { key: { startsWith: "content.legal." } } })).map((r) => [r.key, r.value]));
  const changed = LEGAL_KEYS.filter((k) => (stored.get(legalKey(k)) ?? LEGAL_DEFAULTS[k]) !== v[k]);
  if (!changed.length) return { ok: "No changes to save." };
  await db.$transaction(LEGAL_KEYS.map((k) => db.setting.upsert({ where: { key: legalKey(k) }, update: { value: v[k] }, create: { key: legalKey(k), value: v[k] } })));
  await logActivity(u.phone, "content", "updated legal & bank details", { target: "Store info & banner", detail: `Changed: ${changed.join(", ")}` });
  revalidatePath("/", "layout");
  revalidatePath("/admin/content");
  return { ok: "Saved. Invoices, the footer, product pages and the B2B bank-transfer page now show these details." };
}
