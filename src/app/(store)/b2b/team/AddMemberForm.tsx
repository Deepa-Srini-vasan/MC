"use client";

import { useServerForm } from "@/components/useServerForm";
import { addMember } from "./actions";
import { useT } from "@/i18n/client";

export function AddMemberForm() {
  const t = useT();
  const [state, onSubmit, pending] = useServerForm(addMember);
  return (
    <form onSubmit={onSubmit} className="card grid gap-3 p-5 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
      <h2 className="font-bold sm:col-span-4">{t("b2b.team.addTitle")}</h2>
      <div><label htmlFor="m-name" className="label">{t("b2b.team.name")}</label><input id="m-name" name="name" className="input" required /></div>
      <div><label htmlFor="m-phone" className="label">{t("b2b.team.mobile")}</label><input id="m-phone" name="phone" className="input" inputMode="numeric" required /></div>
      <div><label htmlFor="m-role" className="label">{t("b2b.team.role")}</label>
        <select id="m-role" name="role" className="input"><option value="BUYER">{t("b2b.team.roles.BUYER.label")}</option><option value="ACCOUNTS">{t("b2b.team.roles.ACCOUNTS.label")}</option></select></div>
      <button className="btn-primary" disabled={pending}>{pending ? t("b2b.team.adding") : t("b2b.team.add")}</button>
      {state?.error && <p className="text-sm text-red-700 sm:col-span-4" role="alert">{state.error}</p>}
      {state?.ok && <p className="text-sm text-leaf-700 sm:col-span-4">{state.ok}</p>}
    </form>
  );
}
