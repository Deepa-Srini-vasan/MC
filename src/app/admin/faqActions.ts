"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { getSettings } from "@/lib/core/settings";
import { FAQ_CATEGORIES, FAQ_LIMITS, starterFaqs } from "@/lib/content/faq";

export type FaqResult = { error?: string; message?: string; ok?: boolean; at?: number } | undefined;

async function guard() {
  const u = await requireStaff("settings");
  if (!u) throw new Error("You don't have access to the store FAQ");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

const refresh = () => {
  revalidatePath("/admin/faq");
  revalidatePath("/faq");
};

const opt = (max: number) => z.string().trim().max(max).transform((v) => v || null);
const Item = z.object({
  category: z.enum(FAQ_CATEGORIES, { message: "Pick a topic" }),
  question: z.string().trim().min(5, "Write the question").max(FAQ_LIMITS.question, `Question: ${FAQ_LIMITS.question} characters at most`),
  answer: z.string().trim().min(2, "Write the answer").max(FAQ_LIMITS.answer, `Answer: ${FAQ_LIMITS.answer} characters at most`),
  questionTa: opt(FAQ_LIMITS.question), answerTa: opt(FAQ_LIMITS.answer),
  questionHi: opt(FAQ_LIMITS.question), answerHi: opt(FAQ_LIMITS.answer),
  published: z.boolean(),
});

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "");

export async function saveFaq(_: FaqResult, fd: FormData): Promise<FaqResult> {
  try {
    const u = await guard();
    const id = field(fd, "id");
    const r = Item.safeParse({
      category: field(fd, "category"), question: field(fd, "question"), answer: field(fd, "answer"),
      questionTa: field(fd, "questionTa"), answerTa: field(fd, "answerTa"), questionHi: field(fd, "questionHi"), answerHi: field(fd, "answerHi"),
      published: fd.get("published") === "on",
    });
    if (!r.success) return { error: r.error.issues[0]?.message ?? "Check the fields" };
    for (const [q, a, lang] of [[r.data.questionTa, r.data.answerTa, "Tamil"], [r.data.questionHi, r.data.answerHi, "Hindi"]] as const) {
      if (!!q !== !!a) return { error: `${lang}: fill in both the question and the answer, or leave both empty.` };
    }
    if (id) {
      const row = await db.faqItem.update({ where: { id }, data: r.data }).catch(() => null);
      if (!row) return { error: "This question was deleted. Reload the page." };
    } else {
      const last = await db.faqItem.aggregate({ where: { category: r.data.category }, _max: { sort: true } });
      await db.faqItem.create({ data: { ...r.data, sort: (last._max.sort ?? 0) + 10 } });
    }
    await logActivity(u.phone, "settings", id ? "edited an FAQ" : "added an FAQ", { target: r.data.question.slice(0, 80) });
    refresh();
    return { ok: true, at: Date.now(), message: id ? "Saved." : r.data.published ? "Added and published." : "Added as hidden." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't save the question" };
  }
}

export async function deleteFaq(fd: FormData) {
  const u = await guard();
  const row = await db.faqItem.findUnique({ where: { id: field(fd, "id") } });
  if (!row) return;
  await db.faqItem.delete({ where: { id: row.id } });
  await logActivity(u.phone, "settings", "deleted an FAQ", { target: row.question.slice(0, 80) });
  refresh();
}

export async function togglePublishFaq(fd: FormData) {
  const u = await guard();
  const row = await db.faqItem.findUnique({ where: { id: field(fd, "id") } });
  if (!row) return;
  await db.faqItem.update({ where: { id: row.id }, data: { published: !row.published } });
  await logActivity(u.phone, "settings", row.published ? "hid an FAQ" : "published an FAQ", { target: row.question.slice(0, 80) });
  refresh();
}

/** Moves a question up or down within its topic (swaps with its neighbour, renumbering the topic). */
export async function moveFaq(fd: FormData) {
  await guard();
  const row = await db.faqItem.findUnique({ where: { id: field(fd, "id") } });
  if (!row) return;
  const list = await db.faqItem.findMany({ where: { category: row.category }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }], select: { id: true } });
  const i = list.findIndex((x) => x.id === row.id);
  const j = fd.get("dir") === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j]!, list[i]!];
  await db.$transaction(list.map((x, n) => db.faqItem.update({ where: { id: x.id }, data: { sort: (n + 1) * 10 } })));
  refresh();
}

/** Fills an empty FAQ with starter questions (hidden, for staff to check and publish). */
export async function addStarterFaqs() {
  const u = await guard();
  if (await db.faqItem.count()) return;
  const items = starterFaqs(await getSettings());
  await db.faqItem.createMany({ data: items.map((x, n) => ({ ...x, sort: (n + 1) * 10, published: false })) });
  await logActivity(u.phone, "settings", "added starter FAQs", { detail: `${items.length} questions (hidden)` });
  refresh();
}

/** Publishes every hidden question at once (after checking the starters). */
export async function publishAllFaqs() {
  const u = await guard();
  const r = await db.faqItem.updateMany({ where: { published: false }, data: { published: true } });
  if (r.count) await logActivity(u.phone, "settings", "published all FAQs", { detail: `${r.count} questions` });
  refresh();
}
