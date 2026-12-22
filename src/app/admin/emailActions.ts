"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { notify } from "@/lib/messaging/notify";
import { siteUrl } from "@/lib/core/site";
import { canSend } from "@/lib/marketing/campaigns";
import { EMAIL_DEFS, EMAIL_LIMITS, isEmailKey, renderEmail, sampleVars, unknownVars, type EmailContent } from "@/lib/messaging/emailTemplates";

export type EmailResult = { error?: string; message?: string; ok?: boolean; at?: number } | undefined;

/** Anyone with Customers access can view; only admins and managers change what customers receive. */
async function guardEditor() {
  const u = await requireStaff("customers");
  if (!u) throw new Error("You don't have access to email templates");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  if (!canSend(u.role)) throw new Error("Only admins and managers can change or test customer emails.");
  return u;
}

const Content = z.object({
  subject: z.string().trim().min(1, "Add a subject").max(EMAIL_LIMITS.subject, `Subject: ${EMAIL_LIMITS.subject} characters at most`),
  preheader: z.string().trim().max(EMAIL_LIMITS.preheader, `Preview text: ${EMAIL_LIMITS.preheader} characters at most`),
  body: z.string().trim().min(1, "Write the email").max(EMAIL_LIMITS.body, `Email text: ${EMAIL_LIMITS.body} characters at most`),
  buttonText: z.string().trim().max(EMAIL_LIMITS.buttonText, `Button text: ${EMAIL_LIMITS.buttonText} characters at most`),
  buttonLink: z.string().trim().max(EMAIL_LIMITS.buttonLink, `Button link: ${EMAIL_LIMITS.buttonLink} characters at most`),
});

function parse(fd: FormData): { key: keyof typeof EMAIL_DEFS; content: EmailContent } | { error: string } {
  const key = String(fd.get("key") ?? "");
  if (!isEmailKey(key)) return { error: "Unknown email" };
  const r = Content.safeParse({
    subject: fd.get("subject") ?? "", preheader: fd.get("preheader") ?? "", body: fd.get("body") ?? "",
    buttonText: fd.get("buttonText") ?? "", buttonLink: fd.get("buttonLink") ?? "",
  });
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Check the fields" };
  const bad = unknownVars(key, r.data);
  if (bad.length) return { error: `This email can't fill ${bad.map((b) => `{{${b}}}`).join(", ")}. Use only the variables listed.` };
  if (r.data.buttonText && !r.data.buttonLink) return { error: "Add a link for the button, or clear the button text." };
  if (r.data.buttonLink && !/^(\{\{\s*(link|storeUrl)\s*\}\}[^\s"'<>]*|https?:\/\/[^\s"'<>]+|\/(?!\/)[^\s"'<>]*)$/i.test(r.data.buttonLink)) {
    return { error: "The button link must start with https://, a / (a page on the store), {{link}} or {{storeUrl}}." };
  }
  return { key, content: r.data };
}

const fail = (e: unknown, fallback: string): EmailResult => ({ error: e instanceof Error ? e.message : fallback });

export async function saveEmailTemplate(_: EmailResult, fd: FormData): Promise<EmailResult> {
  try {
    const u = await guardEditor();
    const p = parse(fd);
    if ("error" in p) return { error: p.error };

    if (fd.get("intent") === "test") {
      const to = String(fd.get("testTo") ?? "").trim();
      if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[a-z]{2,}$/i.test(to)) return { error: "Enter the email address to send the test to." };
      const site = siteUrl();
      const marketing = EMAIL_DEFS[p.key].marketing;
      const e = renderEmail(p.content, { siteUrl: site, vars: sampleVars(site), unsubscribeUrl: marketing ? `${site}/unsubscribe/sample` : undefined });
      const parts = { ...e, subject: `[Test] ${e.subject}` };
      await notify("EMAIL", to, `email_test_${p.key}`, `Subject: ${parts.subject}\n\n${e.text}`, undefined, parts);
      await logActivity(u.phone, "customers", "sent a test email", { target: EMAIL_DEFS[p.key].label });
      return { ok: true, at: Date.now(), message: `Test sent with sample details. It's in Messages sent${process.env.RESEND_API_KEY ? "" : " (logged only: no email provider is set up yet)"}. Not saved.` };
    }

    const enabled = fd.get("enabled") === "on";
    await db.emailTemplate.upsert({
      where: { key: p.key },
      update: { ...p.content, enabled, updatedBy: u.phone },
      create: { key: p.key, ...p.content, enabled, updatedBy: u.phone },
    });
    await logActivity(u.phone, "customers", "edited an email template", { target: EMAIL_DEFS[p.key].label, detail: enabled ? "on" : "off" });
    revalidatePath("/admin/emails");
    revalidatePath(`/admin/emails/${p.key}`);
    return { ok: true, at: Date.now(), message: enabled ? "Saved. Customers get this version from now on." : "Saved. This email is turned off, so customers won't get it." };
  } catch (e) {
    return fail(e, "Couldn't save the email");
  }
}

/** Back to the built-in wording (and turned on). */
export async function resetEmailTemplate(fd: FormData) {
  const u = await guardEditor();
  const key = String(fd.get("key") ?? "");
  if (!isEmailKey(key)) return;
  await db.emailTemplate.deleteMany({ where: { key } });
  await logActivity(u.phone, "customers", "reset an email template", { target: EMAIL_DEFS[key].label });
  revalidatePath("/admin/emails");
  revalidatePath(`/admin/emails/${key}`);
}

/** Quick on/off from the list. */
export async function toggleEmailTemplate(fd: FormData) {
  const u = await guardEditor();
  const key = String(fd.get("key") ?? "");
  if (!isEmailKey(key)) return;
  const on = fd.get("on") === "1";
  const d = EMAIL_DEFS[key];
  await db.emailTemplate.upsert({
    where: { key },
    update: { enabled: on, updatedBy: u.phone },
    create: { key, subject: d.subject, preheader: d.preheader, body: d.body, buttonText: d.buttonText, buttonLink: d.buttonLink, enabled: on, updatedBy: u.phone },
  });
  await logActivity(u.phone, "customers", on ? "turned on an email" : "turned off an email", { target: d.label });
  revalidatePath("/admin/emails");
}
