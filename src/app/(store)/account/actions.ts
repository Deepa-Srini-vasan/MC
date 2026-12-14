"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { readSession, normalisePhone } from "@/lib/auth";
import { addressSchema } from "./addressSchema";
import { GENDERS, LANGUAGES, DIET_PREFS, KIDS_AGES, pickKeys } from "@/lib/profile";
import { getT } from "@/i18n/server";
import { setMarketingConsent } from "@/lib/privacy";

type Result = { error?: string; ok?: string } | undefined;

async function me() {
  const s = await readSession();
  if (!s) throw new Error((await getT())("account.errors.loginAgain"));
  return s;
}

export async function setReminders(fd: FormData) {
  const s = await readSession();
  if (!s) return;
  await setMarketingConsent(s.uid, fd.get("on") === "1", "DASHBOARD");
  revalidatePath("/account");
  revalidatePath("/account/privacy");
}

export async function updateProfile(_prev: Result, fd: FormData): Promise<Result> {
  const s = await me();
  const t = await getT();
  const name = String(fd.get("name") ?? "").trim();
  const email = String(fd.get("email") ?? "").trim();
  const birthday = String(fd.get("birthday") ?? "");
  const gender = String(fd.get("gender") ?? "");
  const language = String(fd.get("language") ?? "");
  const altRaw = String(fd.get("altPhone") ?? "").trim();

  if (name.length < 2 || name.length > 80) return { error: t("account.errors.name") };
  if (email && !z.string().email().safeParse(email).success) return { error: t("account.errors.email") };
  let bday: Date | null = null;
  if (birthday) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) return { error: t("account.errors.birthdayDate") };
    bday = new Date(`${birthday}T00:00:00+05:30`);
    const year = Number(birthday.slice(0, 4));
    if (isNaN(+bday) || bday > new Date() || year < 1920) return { error: t("account.errors.birthdayReal") };
  }
  const altPhone = altRaw ? normalisePhone(altRaw) : null;
  if (altRaw && !altPhone) return { error: t("account.errors.altPhone") };

  await db.user.update({
    where: { id: s.uid },
    data: {
      name,
      email: email || null,
      birthday: bday,
      gender: gender in GENDERS ? gender : null,
      language: language in LANGUAGES ? language : null,
      altPhone,
      dietPrefs: pickKeys(fd.getAll("diet"), DIET_PREFS),
      kidsAges: pickKeys(fd.getAll("kids"), KIDS_AGES),
    },
  });
  await setMarketingConsent(s.uid, fd.get("whatsapp") === "on", "PROFILE");
  revalidatePath("/account");
  revalidatePath("/account/profile");
  return { ok: t("account.ok.profile") };
}

const MAX_ADDRESSES = 10;

export async function saveAddress(_prev: Result, fd: FormData): Promise<Result> {
  const s = await me();
  const t = await getT();
  const id = String(fd.get("id") ?? "");
  const parsed = addressSchema(t).safeParse(Object.fromEntries(fd.entries()));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? t("account.errors.checkAddress") };
  const phone = normalisePhone(parsed.data.phone);
  if (!phone) return { error: t("account.errors.mobile") };
  const data = { ...parsed.data, line2: parsed.data.line2 || null, phone };
  const makeDefault = fd.get("isDefault") === "on";

  if (id) {
    const own = await db.address.findFirst({ where: { id, userId: s.uid } });
    if (!own) return { error: t("account.errors.addressNotFound") };
    await db.address.update({ where: { id }, data });
  } else {
    const count = await db.address.count({ where: { userId: s.uid } });
    if (count >= MAX_ADDRESSES) return { error: t("account.errors.maxAddresses", { count: MAX_ADDRESSES }) };
    const created = await db.address.create({ data: { ...data, userId: s.uid, isDefault: count === 0 } });
    if (makeDefault) await setDefault(s.uid, created.id);
  }
  if (id && makeDefault) await setDefault(s.uid, id);
  revalidatePath("/account/addresses");
  revalidatePath("/account");
  return { ok: id ? t("account.ok.addressUpdated") : t("account.ok.addressAdded") };
}

async function setDefault(userId: string, id: string) {
  await db.$transaction([
    db.address.updateMany({ where: { userId }, data: { isDefault: false } }),
    db.address.updateMany({ where: { id, userId }, data: { isDefault: true } }),
  ]);
}

export async function addressAction(fd: FormData) {
  const s = await me();
  const id = String(fd.get("id"));
  const own = await db.address.findFirst({ where: { id, userId: s.uid } });
  if (!own) return;
  if (fd.get("op") === "default") await setDefault(s.uid, id);
  if (fd.get("op") === "delete") {
    await db.address.delete({ where: { id } });
    // Keep one default if any addresses remain.
    if (own.isDefault) {
      const next = await db.address.findFirst({ where: { userId: s.uid } });
      if (next) await db.address.update({ where: { id: next.id }, data: { isDefault: true } });
    }
  }
  revalidatePath("/account/addresses");
  revalidatePath("/account");
}
