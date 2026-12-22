"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { fromIstInput } from "@/lib/core/ist";
import { notify } from "@/lib/messaging/notify";
import { pointsBalance } from "@/lib/marketing/loyalty";
import { siteUrl } from "@/lib/core/site";
import { MESSAGE_MAX, checkLink, renderMessage } from "@/lib/marketing/campaignText";
import { campaignLink, canSend, sendBatch, startCampaign, BATCH_SIZE } from "@/lib/marketing/campaigns";
import { VALID_PHONE, listSegment, maskPhone, parseSegment } from "@/lib/marketing/segments";

export type CampaignResult = { error?: string; message?: string; ok?: boolean; at?: number; id?: string } | undefined;

async function guard() {
  const u = await requireStaff("customers");
  if (!u) throw new Error("You don't have access to broadcasts");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

async function guardSender() {
  const u = await guard();
  if (!canSend(u.role)) throw new Error("Only admins and managers can send or schedule broadcasts. You can save it as a draft.");
  return u;
}

const fail = (e: unknown, fallback: string): CampaignResult => {
  // redirect() works by throwing; let it through
  if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
  return { error: e instanceof Error ? e.message : fallback };
};

const refresh = (id?: string) => {
  revalidatePath("/admin/campaigns");
  if (id) revalidatePath(`/admin/campaigns/${id}`);
};

/** Live audience size and a sample of five (masked phones) for the segment builder. */
export async function previewAudience(segmentJson: string) {
  await guard();
  const parsed = parseSegment(segmentJson);
  if (!parsed.segment) return { error: parsed.error, count: 0, sample: [] as { id: string; name: string; phone: string; tier: string; points: number }[] };
  const { total, users } = await listSegment(parsed.segment, { limit: 5 });
  const sample = await Promise.all(users.map(async (u) => ({ id: u.id, name: u.name ?? "", phone: maskPhone(u.phone), tier: u.loyaltyTier, points: await pointsBalance(u.id) })));
  return { count: total, sample };
}

const formSchema = z.object({
  name: z.string().trim().min(2, "Give the broadcast a name (at least 2 letters)").max(80, "Name is too long (80 characters at most)"),
  channel: z.enum(["WHATSAPP", "SMS"], { message: "Choose WhatsApp or SMS" }),
  message: z.string().trim().min(5, "Write a message").max(MESSAGE_MAX, `Keep the message under ${MESSAGE_MAX} characters`),
  couponCode: z.string().trim().max(20).optional(),
  link: z.string().trim().max(300, "Link is too long").optional(),
});

/** Reads and checks the editor form. Throws with a plain-English message. */
async function readForm(fd: FormData) {
  const p = formSchema.safeParse({
    name: fd.get("name") ?? "",
    channel: fd.get("channel") ?? "",
    message: fd.get("message") ?? "",
    couponCode: fd.get("couponCode") ?? "",
    link: fd.get("link") ?? "",
  });
  if (!p.success) throw new Error(p.error.issues[0]?.message ?? "Please check the details");
  const seg = parseSegment(String(fd.get("segment") ?? "{}"));
  if (!seg.segment) throw new Error(seg.error);
  const { name, channel, message } = p.data;
  const couponCode = p.data.couponCode ? p.data.couponCode.toUpperCase() : null;
  const link = p.data.link || null;
  if (link) {
    const err = checkLink(link);
    if (err) throw new Error(err);
  }
  if (couponCode) {
    const c = await db.coupon.findUnique({ where: { code: couponCode } });
    if (!c || !c.isActive || (c.endsAt && c.endsAt < new Date())) throw new Error(`Coupon ${couponCode} isn't active. Pick an active coupon or none.`);
  }
  if (message.includes("{coupon}") && !couponCode) throw new Error("The message uses {coupon} but no coupon is chosen");
  if (message.includes("{link}") && !link) throw new Error("The message uses {link} but no link is set");
  if (/\{optout\}/.test(message)) throw new Error("Leave out {optout}: the opt-out line is added automatically");
  return { name, channel, message, couponCode, link, segment: JSON.stringify(seg.segment) };
}

/** Saves the editor as a new or existing draft/scheduled broadcast. */
async function upsert(fd: FormData, staff: { phone: string; role: string }) {
  const data = await readForm(fd);
  const id = String(fd.get("id") ?? "");
  if (id) {
    const c = await db.campaign.findUnique({ where: { id } });
    if (!c) throw new Error("Broadcast not found");
    if (c.status !== "DRAFT" && c.status !== "SCHEDULED") throw new Error("This broadcast has already been sent and can't be changed");
    if (c.status === "SCHEDULED" && !canSend(staff.role)) throw new Error("Only admins and managers can change a scheduled broadcast");
    await db.campaign.update({ where: { id }, data });
    return { ...c, ...data };
  }
  return db.campaign.create({ data: { ...data, status: "DRAFT", createdBy: staff.phone } });
}

/**
 * One action for the editor's buttons (the clicked button's `intent`):
 * draft | test | schedule | send
 */
export async function saveCampaign(_prev: CampaignResult, fd: FormData): Promise<CampaignResult> {
  const intent = String(fd.get("intent") ?? "draft");
  let goTo: string | null = null;
  try {
    const staff = await guard();
    if (intent === "test") {
      const data = await readForm(fd);
      if (!VALID_PHONE.test(staff.phone)) return { error: "Your staff account has no valid 10-digit mobile to send a test to" };
      const body = renderMessage(data.message, {
        name: staff.name, points: await pointsBalance(staff.id), tier: staff.loyaltyTier, coupon: data.couponCode,
        link: campaignLink({ link: data.link, channel: data.channel, name: data.name }), optout: `${siteUrl()}/unsubscribe/…`,
      });
      await notify(data.channel === "SMS" ? "SMS" : "WHATSAPP", staff.phone, "broadcast_test", `[TEST] ${body}`);
      return { message: `Test sent to your phone (${maskPhone(staff.phone)}).`, at: Date.now() };
    }
    if (intent === "schedule" || intent === "send") await guardSender();

    const isNew = !fd.get("id");
    const c = await upsert(fd, staff);

    if (intent === "draft") {
      if (c.status === "SCHEDULED") {
        await logActivity(staff.phone, "customers", "edited scheduled broadcast", { target: c.name, targetId: c.id });
        refresh(c.id);
        return { message: "Saved. It's still scheduled.", at: Date.now(), id: c.id };
      }
      await logActivity(staff.phone, "customers", isNew ? "created broadcast draft" : "edited broadcast draft", { target: c.name, targetId: c.id });
      refresh(c.id);
      if (isNew) goTo = `/admin/campaigns/${c.id}?saved=1`;
      else return { message: "Draft saved", at: Date.now(), id: c.id };
    }

    if (intent === "schedule") {
      const when = fromIstInput(String(fd.get("scheduledAt") ?? ""));
      if (!when) return { error: "Pick a date and time to send", id: c.id };
      if (+when < Date.now() + 60_000) return { error: "Pick a time at least a minute from now", id: c.id };
      if (+when > Date.now() + 90 * 86_400_000) return { error: "Schedule within the next 90 days", id: c.id };
      await db.campaign.update({ where: { id: c.id }, data: { status: "SCHEDULED", scheduledAt: when } });
      await logActivity(staff.phone, "customers", "scheduled broadcast", { target: c.name, targetId: c.id, detail: `for ${when.toISOString()}` });
      refresh(c.id);
      goTo = `/admin/campaigns/${c.id}?scheduled=1`;
    }

    if (intent === "send") {
      const ok = await startCampaign(c.id);
      if (!ok) return { error: "This broadcast is already being sent", id: c.id };
      const first = await sendBatch(c.id, BATCH_SIZE);
      const fresh = await db.campaign.findUniqueOrThrow({ where: { id: c.id } });
      await logActivity(staff.phone, "customers", "sent broadcast", { target: c.name, targetId: c.id, detail: `${fresh.audienceCount} customers; first batch: ${first.sent} sent, ${first.skipped} skipped, ${first.failed} failed` });
      refresh(c.id);
      goTo = `/admin/campaigns/${c.id}?started=1`;
    }
  } catch (e) {
    return fail(e, "Could not save the broadcast");
  }
  if (goTo) redirect(goTo);
  return { error: "Unknown action" };
}

async function loadCampaign(fd: FormData) {
  const id = String(fd.get("id") ?? "");
  const c = id ? await db.campaign.findUnique({ where: { id } }) : null;
  if (!c) throw new Error("Broadcast not found");
  return c;
}

/** SCHEDULED → DRAFT. */
export async function unscheduleCampaign(_prev: CampaignResult, fd: FormData): Promise<CampaignResult> {
  try {
    const staff = await guardSender();
    const c = await loadCampaign(fd);
    const r = await db.campaign.updateMany({ where: { id: c.id, status: "SCHEDULED" }, data: { status: "DRAFT", scheduledAt: null } });
    if (!r.count) return { error: "It isn't scheduled any more (it may have started sending)" };
    await logActivity(staff.phone, "customers", "unscheduled broadcast", { target: c.name, targetId: c.id });
    refresh(c.id);
    return { message: "Moved back to drafts", at: Date.now() };
  } catch (e) {
    return fail(e, "Could not unschedule");
  }
}

/** Stops a sending broadcast. Messages already sent stay sent; the rest are not sent. */
export async function cancelCampaign(_prev: CampaignResult, fd: FormData): Promise<CampaignResult> {
  try {
    const staff = await guardSender();
    const c = await loadCampaign(fd);
    const r = await db.campaign.updateMany({ where: { id: c.id, status: { in: ["SENDING", "SCHEDULED"] } }, data: { status: "CANCELLED" } });
    if (!r.count) return { error: "Only scheduled or sending broadcasts can be stopped" };
    await logActivity(staff.phone, "customers", "stopped broadcast", { target: c.name, targetId: c.id, detail: `${c.sentCount} already sent` });
    refresh(c.id);
    return { message: "Stopped. No more messages will go out.", at: Date.now() };
  } catch (e) {
    return fail(e, "Could not stop the broadcast");
  }
}

/** Sends the next batch straight away instead of waiting for the scheduled job. */
export async function sendNextBatch(_prev: CampaignResult, fd: FormData): Promise<CampaignResult> {
  try {
    await guardSender();
    const c = await loadCampaign(fd);
    if (c.status !== "SENDING") return { error: "This broadcast isn't sending" };
    const r = await sendBatch(c.id, BATCH_SIZE);
    refresh(c.id);
    return { message: `${r.sent} sent, ${r.skipped} skipped, ${r.failed} failed${r.done ? ". All done." : ". More to go."}`, at: Date.now() };
  } catch (e) {
    return fail(e, "Could not send the next batch");
  }
}

/** Deletes a draft (never a sent broadcast, which is the record of who was messaged). */
export async function deleteCampaign(_prev: CampaignResult, fd: FormData): Promise<CampaignResult> {
  try {
    const staff = await guard();
    const c = await loadCampaign(fd);
    if (c.status !== "DRAFT") return { error: "Only drafts can be deleted" };
    await db.campaign.delete({ where: { id: c.id } });
    await logActivity(staff.phone, "customers", "deleted broadcast draft", { target: c.name, targetId: c.id });
    refresh();
  } catch (e) {
    return fail(e, "Could not delete the draft");
  }
  redirect("/admin/campaigns");
}

/** Copies any broadcast into a new draft. */
export async function duplicateCampaign(_prev: CampaignResult, fd: FormData): Promise<CampaignResult> {
  let id: string;
  try {
    const staff = await guard();
    const c = await loadCampaign(fd);
    const copy = await db.campaign.create({
      data: { name: `${c.name} (copy)`.slice(0, 80), channel: c.channel, segment: c.segment, message: c.message, couponCode: c.couponCode, link: c.link, status: "DRAFT", createdBy: staff.phone },
    });
    await logActivity(staff.phone, "customers", "copied broadcast", { target: copy.name, targetId: copy.id });
    refresh();
    id = copy.id;
  } catch (e) {
    return fail(e, "Could not copy the broadcast");
  }
  redirect(`/admin/campaigns/${id}`);
}
