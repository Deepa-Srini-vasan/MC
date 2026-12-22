"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/core/db";
import { readSession, normalisePhone } from "@/lib/auth/auth";
import { addressSchema } from "./addressSchema";
import { GENDERS, LANGUAGES, DIET_PREFS, KIDS_AGES, pickKeys } from "@/lib/auth/profile";
import { getT } from "@/i18n/server";
import { setMarketingConsent } from "@/lib/core/privacy";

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

/**
 * Customer profile photo. The picture is turned upright, cropped to a square and saved as a small WebP, which
 * also drops the camera details (location, device) a phone photo carries. Pass remove=1 to delete it.
 */
export async function updateProfilePhoto(_prev: Result, fd: FormData): Promise<Result> {
  const s = await readSession();
  const t = await getT();
  if (!s || s.role !== "CUSTOMER") return { error: t("account.errors.loginAgain") };
  const user = await db.user.findUnique({ where: { id: s.uid }, select: { avatarFile: true } });
  if (!user) return { error: t("account.errors.loginAgain") };
  const { saveImage, deleteImage, MAX_IMAGE_BYTES } = await import("@/lib/content/uploads");

  if (fd.get("remove") === "1") {
    if (user.avatarFile) await deleteImage(user.avatarFile);
    await db.user.update({ where: { id: s.uid }, data: { avatarFile: null } });
    revalidatePath("/account", "layout");
    return { ok: t("account.photo.removed") };
  }

  const file = fd.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: t("account.photo.errChoose") };
  if (file.size > MAX_IMAGE_BYTES) return { error: t("account.photo.errBig") };
  let square: Buffer;
  try {
    const sharp = (await import("sharp")).default;
    square = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(480, 480, { fit: "cover", position: "centre" })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    return { error: t("account.photo.errType") };
  }
  try {
    const saved = await saveImage(new File([new Uint8Array(square)], "photo.webp", { type: "image/webp" }));
    if (user.avatarFile) await deleteImage(user.avatarFile);
    await db.user.update({ where: { id: s.uid }, data: { avatarFile: saved.fileName } });
  } catch {
    return { error: t("account.photo.errSave") };
  }
  revalidatePath("/account", "layout");
  return { ok: t("account.photo.updated") };
}
