"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { notify } from "@/lib/messaging/notify";
import { siteUrl } from "@/lib/core/site";

/** Result shape shown inline by ActionForm. */
type Result = { error?: string; ok?: boolean; message?: string; at?: number } | undefined;

class UserError extends Error {}

async function guard() {
  const u = await requireStaff("reviews");
  if (!u) throw new UserError("You don't have access to this area");
  if (u.mustChangePassword) throw new UserError("Set your own password first");
  return u;
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const done = (message?: string): Result => ({ ok: true, message, at: Date.now() });
const fail = (e: unknown): Result => {
  if (e instanceof UserError) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong. Please try again." };
};

async function load(fd: FormData) {
  const q = await db.productQuestion.findUnique({ where: { id: str(fd, "id") }, include: { product: { select: { name: true, slug: true } } } });
  if (!q) throw new UserError("This question no longer exists");
  return q;
}

function revalidate(slug: string) {
  revalidatePath("/admin/questions");
  revalidatePath(`/p/${slug}`);
}

/**
 * Saves the answer. `publish=1` also publishes it (first answer → WhatsApp to the asker).
 * Editing an already published answer keeps it published and sends nothing.
 */
export async function answerQuestion(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const q = await load(fd);
    const answer = String(fd.get("answer") ?? "").replace(/\r\n?/g, "\n").trim();
    if (answer.length < 2) throw new UserError("Write an answer first");
    if (answer.length > 2000) throw new UserError("Keep the answer under 2,000 characters");
    const question = str(fd, "question").replace(/\s+/g, " ");
    if (question && (question.length < 5 || question.length > 300)) throw new UserError("The question must be 5 to 300 characters");
    const publish = str(fd, "publish") === "1" || q.status === "PUBLISHED";
    const firstAnswer = !q.answeredAt;
    await db.productQuestion.update({
      where: { id: q.id },
      data: {
        answer,
        ...(question ? { question } : {}),
        answeredBy: u.name || u.phone,
        answeredAt: q.answeredAt ?? new Date(),
        status: publish ? "PUBLISHED" : q.status === "REJECTED" ? "PENDING" : q.status,
      },
    });

    // Tell the customer (a service reply to their own question, so marketing opt-out doesn't apply;
    // blocked customers and staff get nothing). Only once, when the answer first goes live.
    let told = false;
    if (publish && (firstAnswer || q.status !== "PUBLISHED") && q.userId) {
      const asker = await db.user.findUnique({ where: { id: q.userId }, select: { phone: true, role: true, blocked: true } });
      const alreadyTold = await db.notification.count({ where: { template: "qa_answered", to: asker?.phone ?? "-", body: { contains: q.id } } });
      if (asker && asker.role === "CUSTOMER" && !asker.blocked && !alreadyTold) {
        const link = `${siteUrl()}/p/${q.product.slug}#questions`;
        await notify("WHATSAPP", asker.phone, "qa_answered", `We've answered your question about ${q.product.name}. See the answer here: ${link} [q:${q.id}]`, { name: q.product.name, link });
        told = true;
      }
    }
    await logActivity(u.phone, "reviews", publish ? (q.status === "PUBLISHED" ? "edited answer" : "answered and published question") : "saved answer", {
      target: q.product.name, targetId: q.id, detail: question || q.question,
    });
    revalidate(q.product.slug);
    return done(publish ? (q.status === "PUBLISHED" ? "Answer updated." : `Published${told ? " and the customer was sent a WhatsApp message" : ""}.`) : "Answer saved (not published yet).");
  } catch (e) {
    return fail(e);
  }
}

export async function setQuestionStatus(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const q = await load(fd);
    const status = str(fd, "status");
    if (!["REJECTED", "PENDING"].includes(status)) throw new UserError("Unknown status");
    await db.productQuestion.update({ where: { id: q.id }, data: { status } });
    await logActivity(u.phone, "reviews", status === "REJECTED" ? "rejected question" : "unpublished question", { target: q.product.name, targetId: q.id, detail: q.question });
    revalidate(q.product.slug);
    return done(status === "REJECTED" ? "Rejected. It won’t be shown." : "Moved back to waiting.");
  } catch (e) {
    return fail(e);
  }
}

export async function deleteQuestion(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const u = await guard();
    const q = await load(fd);
    await db.productQuestion.delete({ where: { id: q.id } });
    await logActivity(u.phone, "reviews", "deleted question", { target: q.product.name, detail: q.question });
    revalidate(q.product.slug);
    return done("Deleted.");
  } catch (e) {
    return fail(e);
  }
}
