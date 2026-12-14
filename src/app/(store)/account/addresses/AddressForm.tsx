"use client";

import { useServerForm } from "@/components/useServerForm";
import { useEffect, useRef, useState } from "react";
import { fillFromPlace, placeLabel, type PincodePlace } from "@/components/address/pincodePlace";
import { saveAddress } from "../actions";
import { useT } from "@/i18n/client";

export type Addr = { id?: string; name: string; phone: string; line1: string; line2: string; city: string; state: string; pincode: string; isDefault?: boolean };

type Result = { error?: string; ok?: string } | undefined;

/**
 * Address fields with the address-book checks. `action` defaults to saving to the address book;
 * the order page's "change delivery address" passes its own action, hidden fields as children
 * and showDefault={false}.
 */
export function AddressForm({ address, states, onDone, submitLabel, action, showDefault = true, children }: {
  address?: Addr; states: string[]; onDone?: () => void; submitLabel: string;
  action?: (prev: Result, fd: FormData) => Promise<Result>; showDefault?: boolean; children?: React.ReactNode;
}) {
  const t = useT();
  const [state, onSubmit, pending] = useServerForm(action ?? saveAddress);
  const [pinNote, setPinNote] = useState<string | null>(null);
  const a = address;
  // City and state are controlled so the pincode can fill them (never replacing a city the person typed).
  const [place, setPlace] = useState<PincodePlace | null>(null);
  const [cityState, setCityState] = useState({ city: a?.city ?? "", state: a?.state ?? "Tamil Nadu" });
  const autoCity = useRef(new Set<string>());
  const lastPin = useRef(a?.pincode ?? "");
  useEffect(() => { if (state?.ok) onDone?.(); }, [state, onDone]);
  // After a successful save the form is cleared (key={state?.ok}); clear what the pincode filled too.
  const initCity = a?.city ?? "", initState = a?.state ?? "Tamil Nadu";
  useEffect(() => {
    if (!state?.ok) return;
    setCityState({ city: initCity, state: initState });
    setPlace(null);
    setPinNote(null);
    autoCity.current.clear();
  }, [state, initCity, initState]);
  async function checkPin(pin: string) {
    if (!/^\d{6}$/.test(pin)) { setPlace(null); return setPinNote(null); }
    if (pin === lastPin.current && pinNote) return;
    lastPin.current = pin;
    const r = await fetch(`/api/pincode?pin=${pin}`).then((x) => x.json()).catch(() => null);
    if (!r) return;
    setPinNote(r.serviceable ? t(r.codAllowed ? "account.addresses.pinOk" : "account.addresses.pinOkPrepaid", { eta: r.eta }) : t("account.addresses.pinBad"));
    setPlace(r.place ?? null);
    if (r.place) setCityState((cs) => fillFromPlace(cs, r.place, states, autoCity.current));
  }
  const id = a?.id ?? "new";
  const areas = place?.areas ?? [];
  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" key={state?.ok}>
      {a?.id && <input type="hidden" name="id" value={a.id} />}
      {children}
      <div><label className="label" htmlFor={`n-${a?.id ?? "new"}`}>{t("account.addresses.name")}</label><input id={`n-${a?.id ?? "new"}`} name="name" defaultValue={a?.name} className="input" required autoComplete="name" /></div>
      <div><label className="label" htmlFor={`ph-${a?.id ?? "new"}`}>{t("account.addresses.mobile")}</label><input id={`ph-${a?.id ?? "new"}`} name="phone" defaultValue={a?.phone} className="input" inputMode="numeric" required autoComplete="tel-national" /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor={`l1-${a?.id ?? "new"}`}>{t("account.addresses.line1")}</label><input id={`l1-${a?.id ?? "new"}`} name="line1" defaultValue={a?.line1} className="input" required autoComplete="address-line1" /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor={`l2-${a?.id ?? "new"}`}>{t("account.addresses.line2")}</label><input id={`l2-${id}`} name="line2" defaultValue={a?.line2} className="input" autoComplete="address-line2" list={areas.length ? `areas-${id}` : undefined} />
        {areas.length > 0 && <><datalist id={`areas-${id}`}>{areas.map((x) => <option key={x} value={x} />)}</datalist><p className="mt-1 text-xs text-ink-faint">{t("account.addresses.areaHint")}</p></>}</div>
      <div>
        <label className="label" htmlFor={`pin-${a?.id ?? "new"}`}>{t("account.addresses.pincode")}</label>
        <input id={`pin-${a?.id ?? "new"}`} name="pincode" defaultValue={a?.pincode} className="input" inputMode="numeric" maxLength={6} required autoComplete="postal-code" onChange={(e) => { if (/^\d{6}$/.test(e.target.value)) checkPin(e.target.value); }} onBlur={(e) => checkPin(e.target.value)} />
        {(pinNote || placeLabel(place)) && <p className="mt-1 text-xs text-ink-soft" aria-live="polite">{placeLabel(place) ? `📍 ${placeLabel(place)} · ` : ""}{pinNote}</p>}
      </div>
      <div><label className="label" htmlFor={`c-${a?.id ?? "new"}`}>{t("account.addresses.city")}</label><input id={`c-${id}`} name="city" value={cityState.city} onChange={(e) => setCityState((cs) => ({ ...cs, city: e.target.value }))} className="input" required autoComplete="address-level2" /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor={`st-${a?.id ?? "new"}`}>{t("account.addresses.state")}</label>
        <select id={`st-${id}`} name="state" value={cityState.state} onChange={(e) => setCityState((cs) => ({ ...cs, state: e.target.value }))} className="input">{states.map((s) => <option key={s}>{s}</option>)}</select></div>
      {showDefault && !a?.isDefault && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="isDefault" className="accent-leaf-700" />{t("account.addresses.useDefault")}</label>}
      {state?.error && <p className="rounded-2xl bg-red-50 px-4 py-2 text-sm text-red-800 sm:col-span-2" role="alert">{state.error}</p>}
      {state?.ok && !onDone && <p className="rounded-2xl bg-leaf-50 px-4 py-2 text-sm font-semibold text-leaf-800 sm:col-span-2" role="status">{state.ok} ✓</p>}
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? t("common.saving") : submitLabel}</button>
        {onDone && <button type="button" className="btn-ghost" onClick={onDone}>{t("common.cancel")}</button>}
      </div>
    </form>
  );
}
