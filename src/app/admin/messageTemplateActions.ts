"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { canSend } from "@/lib/marketing/campaigns";
import { MESSAGE_TEMPLATES } from "@/lib/messaging/messageTemplates";
import { canSwitchOff, cleanOverride, fillWording, PARAM_EXAMPLE } from "@/lib/messaging/messageTemplateRules";
import { clearOverrideCache, effectiveTemplate } from "@/lib/messaging/messageOverrides";
import { notify } from "@/lib/messaging/notify";

type Result = { error?: string; ok?: string };

/** Anyone with Customers access can view; only admins and managers change or test what customers receive. */
async function guardEditor() {
  const u = await requireStaff("customers");
  if (!u) throw new Error("You don't have access to message templates");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  if (!canSend(u.role)) throw new Error("Only admins and managers can change or test customer messages.");
  return u;
}

const fail = (e: unknown): Result => ({ error: e instanceof Error ? e.message : "Something went wrong. Please try again." });
const keyOf = (fd: FormData) => {
  const key = String(fd.get("key") ?? "");
  const spec = Object.hasOwn(MESSAGE_TEMPLATES, key) ? MESSAGE_TEMPLATES[key] : undefined;
  if (!spec) throw new Error("Unknown message");
  return { key, spec };
};
const paramsOf = (spec: (typeof MESSAGE_TEMPLATES)[string]) => spec.whatsapp?.params ?? spec.sms?.params ?? ["message"];

function done(key: string) {
  clearOverrideCache();
  revalidatePath("/admin/messages");
  revalidatePath(`/admin/messages/${key}`);
}

export async function saveMessageTemplate(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guardEditor();
    const { key, spec } = keyOf(fd);
    const input = Object.fromEntries(["waName", "waLanguage", "taName", "hiName", "smsTemplateId", "dltTemplateId", "wording"].map((k) => [k, String(fd.get(k) ?? "")]));
    // An unchanged default wording isn't an override.
    if (input.wording.trim() === spec.sample.trim()) input.wording = "";
    if (input.waName.trim().toLowerCase() === (spec.whatsapp?.name ?? "")) input.waName = "";
    if (input.waLanguage.trim() === (spec.whatsapp?.language ?? "")) input.waLanguage = "";
    const r = cleanOverride(input, paramsOf(spec).length);
    if ("error" in r) return { error: r.error };
    const isOff = fd.get("isOff") === "on";
    if (isOff && !canSwitchOff(key, spec)) return { error: "This message can't be switched off: customers need it." };
    const empty = !isOff && Object.values(r.ok).every((v) => v === null);
    const before = await db.messageTemplate.findUnique({ where: { key } });
    if (empty) await db.messageTemplate.deleteMany({ where: { key } });
    else await db.messageTemplate.upsert({ where: { key }, update: { ...r.ok, isOff, updatedBy: u.phone }, create: { key, ...r.ok, isOff, updatedBy: u.phone } });
    const changes = [
      r.ok.waName !== (before?.waName ?? null) && `WhatsApp template ${r.ok.waName ?? "back to default"}`,
      (r.ok.taName !== (before?.taName ?? null) || r.ok.hiName !== (before?.hiName ?? null)) && "translations",
      r.ok.smsTemplateId !== (before?.smsTemplateId ?? null) && "SMS template",
      r.ok.wording !== (before?.wording ?? null) && "wording",
      isOff !== (before?.isOff ?? false) && (isOff ? "switched off" : "switched on"),
    ].filter(Boolean).join(", ");
    await logActivity(u.phone, "customers", "updated message template", { target: key, detail: changes || "no change" });
    done(key);
    return { ok: isOff ? "Saved. This message is switched off and won't be sent." : "Saved" };
  } catch (e) {
    return fail(e);
  }
}

export async function resetMessageTemplate(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guardEditor();
    const { key } = keyOf(fd);
    const del = await db.messageTemplate.deleteMany({ where: { key } });
    if (del.count) await logActivity(u.phone, "customers", "reset message template", { target: key });
    done(key);
    return { ok: "Back to the built-in settings" };
  } catch (e) {
    return fail(e);
  }
}

/** Sends the message with example values to the staff member's own phone, through the real provider if set up. */
export async function sendTestMessage(_prev: Result | undefined, fd: FormData): Promise<Result> {
  try {
    const u = await guardEditor();
    const { key, spec } = keyOf(fd);
    const channel = fd.get("channel") === "SMS" ? "SMS" : "WHATSAPP";
    const eff = await effectiveTemplate(key);
    if (eff.off) return { error: "This message is switched off. Switch it on to test it." };
    if (spec.secret) return { error: "Messages carrying codes can't be test-sent from here." };
    const names = paramsOf(spec);
    const vars = Object.fromEntries(names.map((n) => [n, PARAM_EXAMPLE[n]]));
    const body = fillWording(eff.spec?.sample ?? spec.sample, names.map((n) => PARAM_EXAMPLE[n]));
    await notify(channel, u.phone, key, `[Test] ${body}`, vars);
    const last = await db.notification.findFirst({ where: { to: u.phone, template: key }, orderBy: { createdAt: "desc" }, select: { status: true, body: true } });
    await logActivity(u.phone, "customers", "sent test message", { target: key, detail: channel });
    revalidatePath(`/admin/messages/${key}`);
    const why = last?.body.match(/\[Not sent: ([^\]]+)\]/)?.[1];
    if (last?.status === "FAILED") return { error: `Not sent: ${why ?? "see Messages sent"}` };
    if (last?.status === "LOGGED") return { ok: `No ${channel === "SMS" ? "SMS" : "WhatsApp"} provider is set up, so the test was only recorded in Messages sent.` };
    return { ok: `Test sent to your number ${u.phone}` };
  } catch (e) {
    return fail(e);
  }
}
