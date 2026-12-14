"use client";

import { useState } from "react";
import { addressAction } from "../actions";
import { AddressForm, type Addr } from "./AddressForm";
import { useT } from "@/i18n/client";

export function AddressCard({ address, states }: { address: Addr & { id: string }; states: string[] }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const a = address;
  return (
    <li className={`card grid gap-3 p-5 ${a.isDefault ? "border-leaf-500" : ""}`}>
      {editing ? (
        <AddressForm address={a} states={states} onDone={() => setEditing(false)} submitLabel={t("account.addresses.save")} />
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="min-w-0 break-words text-sm"><b>{a.name}</b> · <span className="tnum">{a.phone}</span><br />
              <span className="text-ink-soft">{a.line1}{a.line2 ? `, ${a.line2}` : ""}, {a.city}, {a.state} {a.pincode}</span></p>
            {a.isDefault && <span className="pill bg-leaf-100 text-leaf-800">{t("account.addresses.default")}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-ghost py-1.5" onClick={() => setEditing(true)}>{t("common.edit")}</button>
            {!a.isDefault && (
              <form action={addressAction}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="op" value="default" /><button className="btn-ghost py-1.5">{t("account.addresses.makeDefault")}</button></form>
            )}
            {confirmDelete ? (
              <form action={addressAction} className="flex flex-wrap items-center gap-2 text-sm">
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="op" value="delete" />
                <span>{t("account.addresses.deleteQ")}</span>
                <button className="btn-ghost py-1.5 text-red-700">{t("account.addresses.yesDelete")}</button>
                <button type="button" className="text-ink-soft underline" onClick={() => setConfirmDelete(false)}>{t("account.addresses.keep")}</button>
              </form>
            ) : (
              <button type="button" className="text-sm text-red-700 underline" onClick={() => setConfirmDelete(true)}>{t("common.delete")}</button>
            )}
          </div>
        </>
      )}
    </li>
  );
}
