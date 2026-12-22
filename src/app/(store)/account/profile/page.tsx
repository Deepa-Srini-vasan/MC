import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth/auth";
import { getSettings } from "@/lib/core/settings";
import { GENDERS, LANGUAGES, DIET_PREFS, KIDS_AGES, birthdayInput } from "@/lib/auth/profile";
import { ProfileForm } from "./ProfileForm";
import { SignInSecurity } from "./SignInSecurity";
import { ProfilePhoto } from "./ProfilePhoto";
import { AccountHeading } from "../AccountHeading";
import { getT } from "@/i18n/server";

/** Option labels in the visitor's language (keys stay as stored). */
const tr = (t: Awaited<ReturnType<typeof getT>>, ns: string, opts: Record<string, string>) =>
  Object.fromEntries(Object.entries(opts).map(([k, v]) => [k, t.dyn(`account.profile.${ns}.${k}`, undefined, v)]));

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("account.meta.profile"), robots: { index: false } };
}

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=/account/profile");
  const [settings, t] = await Promise.all([getSettings(), getT()]);
  return (
    <>
      <AccountHeading icon="profile" title={t("account.meta.profile")} />
      <div className="acct-panel acct-cards grid min-w-0 gap-6">
      <ProfilePhoto url={user.avatarFile ? `/api/account/avatar/${user.avatarFile}` : null} initial={(user.name?.trim()[0] ?? "★").toUpperCase()} />
      <ProfileForm
        user={{
          name: user.name ?? "", phone: user.phone, email: user.email ?? "", birthday: birthdayInput(user.birthday), gender: user.gender ?? "",
          language: user.language ?? "", altPhone: user.altPhone ?? "", diet: user.dietPrefs.split(",").filter(Boolean),
          kids: user.kidsAges.split(",").filter(Boolean), whatsapp: !user.marketingOptOut,
        }}
        genders={tr(t, "genders", GENDERS)} languages={LANGUAGES} diets={tr(t, "diets", DIET_PREFS)} kidsAges={tr(t, "kidsAges", KIDS_AGES)} birthdayPoints={settings.birthdayPoints}
      />
      <SignInSecurity phone={user.phone} loginEmail={user.loginEmail} email={user.email} />
      </div>
    </>
  );
}
