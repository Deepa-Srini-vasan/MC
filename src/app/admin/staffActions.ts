"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { logActivity } from "@/lib/core/audit";
import { requireStaff, isStaff, normalisePhone, checkPassword, STAFF_ROLES, createSession, readSession } from "@/lib/auth/auth";
import { revokeAllSessions } from "@/lib/auth/staffSecurity";

type Result = { error?: string; ok?: string } | undefined;

async function admin() {
  const u = await requireStaff("users");
  if (!u || u.mustChangePassword) throw new Error("Only admins can manage staff");
  return u;
}
const validRole = (r: string) => (STAFF_ROLES as readonly string[]).includes(r);

/** At least one active admin must remain, so nobody gets locked out of the panel. */
async function wouldLeaveNoAdmin(changingId: string) {
  const others = await db.user.count({ where: { role: "ADMIN", staffActive: true, id: { not: changingId } } });
  return others === 0;
}

export async function createStaff(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const me = await admin();
    const name = String(fd.get("name") ?? "").trim();
    const phone = normalisePhone(String(fd.get("phone") ?? ""));
    const email = String(fd.get("email") ?? "").trim() || null;
    const role = String(fd.get("role"));
    const password = String(fd.get("password") ?? "");
    if (name.length < 2) return { error: "Enter the person's name" };
    if (!phone) return { error: "Enter a valid 10-digit mobile number" };
    if (!validRole(role)) return { error: "Choose a role" };
    const pwErr = checkPassword(password);
    if (pwErr) return { error: `Temporary password: ${pwErr.toLowerCase()}` };

    const existing = await db.user.findUnique({ where: { phone } });
    if (existing && isStaff(existing.role)) return { error: "This number already has a staff account" };
    if (existing) return { error: "This number is a customer account. Use the person's work number, or another number, for staff login." };

    await db.user.create({
      data: {
        phone, name, email, role, password: await bcrypt.hash(password, 10),
        mustChangePassword: true, passwordChangedAt: new Date(), createdById: me.id,
      },
    });
    await logActivity(me.phone, "users", "added staff member", { target: name, detail: `${phone} · ${role}` });
    revalidatePath("/admin/users");
    return { ok: `${name} can now sign in at /admin/login with ${phone} and the temporary password. They'll be asked to choose their own password.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not add staff member" };
  }
}

export async function updateStaff(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const me = await admin();
    const id = String(fd.get("id"));
    const user = await db.user.findUnique({ where: { id } });
    if (!user || !isStaff(user.role)) return { error: "Staff member not found" };
    const name = String(fd.get("name") ?? "").trim();
    const email = String(fd.get("email") ?? "").trim() || null;
    const jobTitle = String(fd.get("jobTitle") ?? "").trim().slice(0, 60) || null;
    const role = String(fd.get("role"));
    if (name.length < 2) return { error: "Enter a name" };
    if (!validRole(role)) return { error: "Choose a role" };
    if (role !== user.role) {
      if (id === me.id) return { error: "You can't change your own role. Ask another admin." };
      if (user.role === "ADMIN" && (await wouldLeaveNoAdmin(id))) return { error: "There must be at least one active admin" };
    }
    await db.user.update({ where: { id }, data: { name, email, jobTitle, role } });
    await logActivity(me.phone, "users", "updated staff member", { target: name, detail: role !== user.role ? `role ${user.role} → ${role}` : undefined });
    revalidatePath("/admin/users");
    revalidatePath(`/admin/users/${id}`);
    return { ok: "Saved" };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not save" };
  }
}

export async function resetStaffPassword(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const me = await admin();
    const id = String(fd.get("id"));
    const password = String(fd.get("password") ?? "");
    const user = await db.user.findUnique({ where: { id } });
    if (!user || !isStaff(user.role)) return { error: "Staff member not found" };
    if (id === me.id) return { error: "Change your own password from My account" };
    const pwErr = checkPassword(password);
    if (pwErr) return { error: pwErr };
    await db.user.update({
      where: { id },
      data: { password: await bcrypt.hash(password, 10), mustChangePassword: true, passwordChangedAt: new Date(), failedLogins: 0, lockedUntil: null },
    });
    await revokeAllSessions(id);
    await logActivity(me.phone, "users", "reset staff password", { target: user.name ?? user.phone });
    revalidatePath(`/admin/users/${id}`);
    return { ok: "Password reset. They've been signed out everywhere and must choose a new password at their next sign-in." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not reset password" };
  }
}

export async function setStaffActive(fd: FormData) {
  const me = await admin();
  const id = String(fd.get("id"));
  const active = fd.get("active") === "1";
  const user = await db.user.findUnique({ where: { id } });
  if (!user || !isStaff(user.role)) throw new Error("Staff member not found");
  if (!active) {
    if (id === me.id) throw new Error("You can't switch off your own account");
    if (user.role === "ADMIN" && (await wouldLeaveNoAdmin(id))) throw new Error("There must be at least one active admin");
  }
  await db.user.update({ where: { id }, data: { staffActive: active, failedLogins: 0, lockedUntil: null } });
  if (!active) await revokeAllSessions(id);
  await logActivity(me.phone, "users", active ? "switched on staff account" : "switched off staff account", { target: user.name ?? user.phone });
  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${id}`);
}

export async function unlockStaff(fd: FormData) {
  const me = await admin();
  const id = String(fd.get("id"));
  const user = await db.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null } });
  await logActivity(me.phone, "users", "unlocked staff account", { target: user.name ?? user.phone });
  revalidatePath(`/admin/users/${id}`);
}

/** Any staff member: update own name and password. */
export async function updateMyAccount(_prev: Result, fd: FormData): Promise<Result> {
  const me = await requireStaff("account");
  if (!me) return { error: "Please sign in again" };
  const name = String(fd.get("name") ?? "").trim();
  const current = String(fd.get("current") ?? "");
  const next = String(fd.get("next") ?? "");
  const confirm = String(fd.get("confirm") ?? "");
  if (name.length < 2) return { error: "Enter your name" };
  const profile = readStaffProfile(fd);
  if ("error" in profile) return { error: profile.error };

  if (next || me.mustChangePassword) {
    if (!me.password || !(await bcrypt.compare(current, me.password))) return { error: "Your current password is not correct" };
    const pwErr = checkPassword(next);
    if (pwErr) return { error: pwErr };
    if (next !== confirm) return { error: "The new passwords don't match" };
    if (await bcrypt.compare(next, me.password)) return { error: "Choose a password different from the current one" };
    const sid = (await readSession())?.sid; // before the change, which ends sign-ins made until now
    await db.user.update({
      where: { id: me.id },
      data: { name, ...profile, password: await bcrypt.hash(next, 10), mustChangePassword: false, passwordChangedAt: new Date() },
    });
    // Other devices are signed out by the password change; keep this one signed in.
    await revokeAllSessions(me.id, sid);
    await createSession(me.id, me.role, { sid });
    revalidatePath("/admin");
    if (me.mustChangePassword) redirect("/admin");
    return { ok: "Password changed. Other devices have been signed out." };
  }
  await db.user.update({ where: { id: me.id }, data: { name, ...profile } });
  revalidatePath("/admin", "layout");
  return { ok: "Saved" };
}

/** Optional staff profile fields shared by My account and the admin's edit screen. */
function readStaffProfile(fd: FormData): { error: string } | { email: string | null; jobTitle: string | null; altPhone: string | null; emergencyName: string | null; emergencyPhone: string | null } {
  const str = (k: string, max: number) => String(fd.get(k) ?? "").trim().slice(0, max) || null;
  const email = str("email", 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "That email address doesn't look right" };
  const phone = (k: string, label: string) => {
    const raw = str(k, 20);
    if (!raw) return { v: null as string | null };
    const n = normalisePhone(raw);
    return n ? { v: n } : { err: `${label} should be a 10-digit Indian mobile number` };
  };
  const alt = phone("altPhone", "Alternate mobile");
  if ("err" in alt) return { error: alt.err! };
  const em = phone("emergencyPhone", "Emergency contact number");
  if ("err" in em) return { error: em.err! };
  const emergencyName = str("emergencyName", 80);
  if (!!emergencyName !== !!em.v) return { error: "Add both a name and a number for the emergency contact, or leave both empty" };
  return { email, jobTitle: str("jobTitle", 60), altPhone: alt.v, emergencyName, emergencyPhone: em.v };
}

/** Staff profile photo (JPG/PNG/WebP up to 5 MB). Pass "remove" to delete it. */
export async function updateMyPhoto(_prev: Result, fd: FormData): Promise<Result> {
  const me = await requireStaff("account");
  if (!me) return { error: "Please sign in again" };
  const { saveImage, deleteImage } = await import("@/lib/content/uploads");
  if (fd.get("remove") === "1") {
    if (me.avatarFile) await deleteImage(me.avatarFile);
    await db.user.update({ where: { id: me.id }, data: { avatarFile: null } });
    revalidatePath("/admin", "layout");
    return { ok: "Photo removed" };
  }
  const file = fd.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo" };
  try {
    const saved = await saveImage(file);
    if (me.avatarFile) await deleteImage(me.avatarFile);
    await db.user.update({ where: { id: me.id }, data: { avatarFile: saved.fileName } });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not upload the photo" };
  }
  revalidatePath("/admin", "layout");
  return { ok: "Photo updated" };
}
