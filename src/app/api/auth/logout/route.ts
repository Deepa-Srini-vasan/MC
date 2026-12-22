import { redirectTo } from "@/lib/core/http";
import { db } from "@/lib/core/db";
import { destroySession, readSession, isStaff } from "@/lib/auth/auth";

export async function POST(req: Request) {
  const s = await readSession();
  const fd = await req.formData().catch(() => null);
  // Staff: end this device's entry in "Where you're signed in".
  if (s?.sid && isStaff(s.role)) {
    await db.staffSession.updateMany({ where: { id: s.sid, userId: s.uid, revokedAt: null }, data: { revokedAt: new Date() } }).catch(() => {});
  }
  // Customers: "Log out of all devices" signs out every phone and browser (sign-ins before now stop working).
  if (s && s.role === "CUSTOMER" && fd?.get("everywhere") === "1") {
    await db.user.update({ where: { id: s.uid }, data: { sessionsValidFrom: new Date() } }).catch(() => {});
  }
  await destroySession();
  // Staff go back to the staff sign-in page; customers to the shop.
  return redirectTo(s && isStaff(s.role) ? "/admin/login" : "/");
}
