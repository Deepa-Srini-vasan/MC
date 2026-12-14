"use client";

import { useServerForm } from "@/components/useServerForm";
import { updateProfile } from "../actions";
import { useT } from "@/i18n/client";

type Opt = Record<string, string>;
type Props = {
  user: { name: string; phone: string; email: string; birthday: string; gender: string; language: string; altPhone: string; diet: string[]; kids: string[]; whatsapp: boolean };
  genders: Opt; languages: Opt; diets: Opt; kidsAges: Opt; birthdayPoints: number;
};

export function ProfileForm({ user, genders, languages, diets, kidsAges, birthdayPoints }: Props) {
  const t = useT();
  const [state, onSubmit, pending] = useServerForm(updateProfile);
  const chip = "flex cursor-pointer items-center gap-2 rounded-full border-2 border-line px-3.5 py-1.5 text-sm font-semibold has-[:checked]:border-leaf-600 has-[:checked]:bg-leaf-50";
  return (
    <form onSubmit={onSubmit} className="grid gap-6">
      <section className="card grid gap-4 p-5 sm:p-6">
        <h2 className="text-lg font-bold">{t("account.profile.about")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label htmlFor="p-name" className="label">{t("account.profile.fullName")}</label><input id="p-name" name="name" defaultValue={user.name} className="input" required maxLength={80} autoComplete="name" /></div>
          <div><label htmlFor="p-phone" className="label">{t("account.profile.mobileLogin")}</label><input id="p-phone" value={`+91 ${user.phone}`} className="input bg-leaf-50" disabled /></div>
          <div><label htmlFor="p-email" className="label">{t("account.profile.email")}</label><input id="p-email" name="email" type="email" defaultValue={user.email} className="input" autoComplete="email" /></div>
          <div><label htmlFor="p-alt" className="label">{t("account.profile.altMobile")}</label><input id="p-alt" name="altPhone" defaultValue={user.altPhone} className="input" inputMode="numeric" maxLength={14} /></div>
          <div>
            <label htmlFor="p-bday" className="label">{t("account.profile.birthday")}</label>
            <input id="p-bday" name="birthday" type="date" defaultValue={user.birthday} max={new Date().toISOString().slice(0, 10)} className="input" autoComplete="bday" />
            {birthdayPoints > 0 && <p className="mt-1 text-xs text-ink-soft">{t("account.profile.birthdayPoints", { points: birthdayPoints })}</p>}
          </div>
          <div><label htmlFor="p-gender" className="label">{t("account.profile.gender")}</label>
            <select id="p-gender" name="gender" defaultValue={user.gender} className="input">
              <option value="">—</option>{Object.entries(genders).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></div>
          <div className="sm:col-span-2"><label htmlFor="p-lang" className="label">{t("common.lang.messages")}</label>
            <select id="p-lang" name="language" defaultValue={user.language} className="input">
              <option value="">{t("common.lang.englishDefault")}</option>{Object.entries(languages).filter(([k]) => k !== "en").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></div>
        </div>
      </section>

      <section className="card grid gap-4 p-5 sm:p-6">
        <div><h2 className="text-lg font-bold">{t("account.profile.family")}</h2><p className="text-sm text-ink-soft">{t("account.profile.familyNote")}</p></div>
        <fieldset className="grid gap-2">
          <legend className="label">{t("account.profile.foodPrefs")}</legend>
          <div className="flex flex-wrap gap-2">
            {Object.entries(diets).map(([k, v]) => <label key={k} className={chip}><input type="checkbox" name="diet" value={k} defaultChecked={user.diet.includes(k)} className="accent-leaf-700" />{v}</label>)}
          </div>
        </fieldset>
        <fieldset className="grid gap-2">
          <legend className="label">{t("account.profile.kids")}</legend>
          <div className="flex flex-wrap gap-2">
            {Object.entries(kidsAges).map(([k, v]) => <label key={k} className={chip}><input type="checkbox" name="kids" value={k} defaultChecked={user.kids.includes(k)} className="accent-leaf-700" />{v}</label>)}
          </div>
        </fieldset>
      </section>

      <section className="card grid gap-3 p-5 sm:p-6">
        <h2 className="text-lg font-bold">{t("account.profile.messages")}</h2>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="whatsapp" defaultChecked={user.whatsapp} className="mt-0.5 h-4 w-4 accent-leaf-700" />
          <span><b>{t("account.profile.whatsapp")}</b><span className="block text-ink-soft">{t("account.profile.whatsappNote")}</span></span>
        </label>
      </section>

      {state?.error && <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{state.error}</p>}
      {state?.ok && <p className="rounded-2xl bg-leaf-50 px-4 py-3 text-sm font-semibold text-leaf-800" role="status">{state.ok} ✓</p>}
      <button className="btn-primary justify-self-start px-8 py-3" disabled={pending}>{pending ? t("common.saving") : t("account.profile.save")}</button>
    </form>
  );
}
