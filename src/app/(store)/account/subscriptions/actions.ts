"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { readSession } from "@/lib/auth/auth";
import { FREQUENCIES } from "@/lib/orders/subscriptions";
import { getT } from "@/i18n/server";

const DAY = 86400000;

async function mine(id: string) {
  const s = await readSession();
  const t = await getT();
  if (!s) throw new Error(t("account.errors.login"));
  const sub = await db.subscription.findFirst({ where: { id, userId: s.uid } });
  if (!sub) throw new Error(t("account.errors.subNotFound"));
  if (sub.status === "CANCELLED") throw new Error(t("account.errors.subCancelled"));
  return sub;
}

export async function manageSubscription(fd: FormData) {
  const sub = await mine(String(fd.get("id")));
  const action = String(fd.get("op"));
  switch (action) {
    case "skip":
      await db.subscription.update({ where: { id: sub.id }, data: { nextRunAt: new Date(sub.nextRunAt.getTime() + sub.frequencyDays * DAY) } });
      break;
    case "pause": {
      const weeks = Math.min(12, Math.max(1, Number(fd.get("weeks")) || 4));
      const until = new Date(Date.now() + weeks * 7 * DAY);
      await db.subscription.update({ where: { id: sub.id }, data: { status: "PAUSED", pausedUntil: until, nextRunAt: sub.nextRunAt < until ? until : sub.nextRunAt } });
      break;
    }
    case "resume": {
      // Only a paused subscription resumes (a "Payment needed" one stays that way until it is paid).
      if (sub.status !== "PAUSED") break;
      // Resumed before the pause ended: the next box comes tomorrow, not at the old pause end date.
      const pushedByPause = !!sub.pausedUntil && +sub.nextRunAt === +sub.pausedUntil;
      const soon = new Date(Date.now() + DAY);
      await db.subscription.update({ where: { id: sub.id }, data: { status: "ACTIVE", pausedUntil: null, nextRunAt: sub.nextRunAt < new Date() || pushedByPause ? soon : sub.nextRunAt } });
      break;
    }
    case "frequency": {
      const days = Number(fd.get("frequencyDays"));
      if (!FREQUENCIES.some((f) => f.days === days)) throw new Error((await getT())("account.errors.frequency"));
      await db.subscription.update({ where: { id: sub.id }, data: { frequencyDays: days } });
      break;
    }
    case "cancel":
      await db.subscription.update({ where: { id: sub.id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: String(fd.get("reason") ?? "").slice(0, 200) || null } });
      break;
  }
  revalidatePath("/account/subscriptions");
}

export async function updateSubscriptionItem(fd: FormData) {
  const sub = await mine(String(fd.get("id")));
  const itemId = String(fd.get("itemId"));
  const qty = Math.max(0, Math.min(20, Number(fd.get("qty")) || 0));
  const items = await db.subscriptionItem.findMany({ where: { subscriptionId: sub.id } });
  if (!items.some((i) => i.id === itemId)) throw new Error((await getT())("account.errors.itemNotFound"));
  if (qty === 0) {
    if (items.length === 1) throw new Error((await getT())("account.errors.lastItem"));
    await db.subscriptionItem.delete({ where: { id: itemId } });
  } else {
    await db.subscriptionItem.update({ where: { id: itemId }, data: { qty } });
  }
  revalidatePath("/account/subscriptions");
}
