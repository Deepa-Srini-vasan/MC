import { redirect } from "next/navigation";
import { currentUser, isStaff, needsTwoStepSetup, requireStaff } from "@/lib/auth/auth";

export async function pageGuard(area: string) {
  if (area !== "account") {
    const me = await currentUser();
    if (me && isStaff(me.role)) {
      // Staff given a temporary password must set their own before using the panel.
      if (me.mustChangePassword) redirect("/admin/account?first=1");
      // Store requires two-step login and this person hasn't set it up yet.
      if (await needsTwoStepSetup(me)) redirect("/admin/account?setup2fa=1");
    }
  }
  const u = await requireStaff(area);
  if (!u) redirect("/admin");
  return u;
}
