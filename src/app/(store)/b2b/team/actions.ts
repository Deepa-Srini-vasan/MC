"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { readSession, normalisePhone, isStaff } from "@/lib/auth/auth";
import { currentBusiness } from "@/lib/b2b/b2b";
import { notify } from "@/lib/messaging/notify";
import { getT } from "@/i18n/server";

const MAX_MEMBERS = 10;

async function owner() {
  const s = await readSession();
  const b = await currentBusiness();
  if (!s || !b || b.memberRole !== "OWNER" || b.status !== "APPROVED") throw new Error((await getT())("b2b.team.errors.ownerOnly"));
  return { s, b };
}

export async function addMember(_prev: { error?: string; ok?: string } | undefined, fd: FormData) {
  const t = await getT();
  try {
    const { s, b } = await owner();
    const phone = normalisePhone(String(fd.get("phone") ?? ""));
    const name = String(fd.get("name") ?? "").trim();
    const role = String(fd.get("role"));
    if (!phone) return { error: t("b2b.team.errors.mobile") };
    if (name.length < 2) return { error: t("b2b.team.errors.name") };
    if (!["BUYER", "ACCOUNTS"].includes(role)) return { error: t("b2b.team.errors.role") };
    if ((await db.businessMember.count({ where: { businessId: b.id } })) >= MAX_MEMBERS) return { error: t("b2b.team.errors.max", { count: MAX_MEMBERS }) };

    const user = await db.user.upsert({ where: { phone }, update: {}, create: { phone, name } });
    if (user.id === s.uid) return { error: t("b2b.team.errors.own") };
    if (isStaff(user.role)) return { error: t("b2b.team.errors.staff") };
    if (await db.businessAccount.findUnique({ where: { userId: user.id } })) return { error: t("b2b.team.errors.otherOwner") };
    const existing = await db.businessMember.findUnique({ where: { userId: user.id } });
    if (existing) return { error: existing.businessId === b.id ? t("b2b.team.errors.already") : t("b2b.team.errors.otherTeam") };

    await db.businessMember.create({ data: { businessId: b.id, userId: user.id, role, invitedBy: s.uid } });
    if (!user.name) await db.user.update({ where: { id: user.id }, data: { name } });
    await notify("WHATSAPP", phone, "b2b_team_invite", `${b.contactName} added you to the ${b.businessName} business account on Nutri Foodzee. Log in with this mobile number at ${process.env.SITE_URL || "http://localhost:3000"}/b2b`);
    revalidatePath("/b2b/team");
    return { ok: t("b2b.team.addedOk", { name }) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : t("b2b.team.errors.failed") };
  }
}

export async function changeMember(fd: FormData) {
  const { b } = await owner();
  const id = String(fd.get("id"));
  const m = await db.businessMember.findFirst({ where: { id, businessId: b.id } });
  if (!m) throw new Error((await getT())("b2b.team.errors.notFound"));
  if (fd.get("op") === "remove") await db.businessMember.delete({ where: { id } });
  else {
    const role = String(fd.get("role"));
    if (["BUYER", "ACCOUNTS"].includes(role)) await db.businessMember.update({ where: { id }, data: { role } });
  }
  revalidatePath("/b2b/team");
}
