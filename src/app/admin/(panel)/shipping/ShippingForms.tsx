"use client";

import { useServerForm } from "@/components/useServerForm";
import { bulkAddPincodePrefixes, deletePincodePrefix, savePincodePrefix, type FormResult } from "../../setupActions";

const ZONE_OPTIONS = [
  { value: "LOCAL", label: "Local" },
  { value: "REGIONAL", label: "Regional" },
  { value: "NATIONAL", label: "National" },
];

export function Msg({ state }: { state?: FormResult }) {
  if (state?.error) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p>;
  if (state?.ok) return <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-800" role="status">{state.ok}</p>;
  return null;
}

function RuleFields({ id, zone = "NATIONAL", cod = true, days = 5 }: { id: string; zone?: string; cod?: boolean; days?: number }) {
  return (
    <>
      <div>
        <label htmlFor={`${id}-zone`} className="label">Zone</label>
        <select id={`${id}-zone`} name="zone" defaultValue={zone} className="input">
          {ZONE_OPTIONS.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-days`} className="label">Delivery days</label>
        <input id={`${id}-days`} name="etaDays" type="number" min={1} max={15} step={1} defaultValue={days} className="input tnum" required />
      </div>
      <label className="flex items-center gap-2 self-end pb-2.5 text-sm font-semibold">
        <input type="checkbox" name="codAllowed" defaultChecked={cod} className="h-4 w-4 accent-leaf-700" />
        Cash on delivery allowed
      </label>
    </>
  );
}

export function AddPrefixForm() {
  const [state, onSubmit, pending] = useServerForm(savePincodePrefix);
  return (
    <form onSubmit={onSubmit} className="card grid gap-3 p-5" key={state?.ok}>
      <h2 className="font-bold">Add a pincode area</h2>
      <input type="hidden" name="mode" value="create" />
      <div className="grid gap-3 sm:grid-cols-4">
        <div>
          <label htmlFor="ap-prefix" className="label">First 3 digits</label>
          <input id="ap-prefix" name="prefix" className="input tnum" inputMode="numeric" pattern="[1-9][0-9]{2}" maxLength={3} placeholder="637" required aria-describedby="ap-hint" />
        </div>
        <RuleFields id="ap" />
      </div>
      <p id="ap-hint" className="text-xs text-ink-soft">Covers every pincode that starts with these digits, e.g. 637 covers 637001–637999.</p>
      <Msg state={state} />
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Adding…" : "Add area"}</button>
    </form>
  );
}

export function BulkAddForm() {
  const [state, onSubmit, pending] = useServerForm(bulkAddPincodePrefixes);
  return (
    <form onSubmit={onSubmit} className="card grid gap-3 p-5" key={state?.ok}>
      <h2 className="font-bold">Add many at once</h2>
      <div>
        <label htmlFor="bp-list" className="label">Pincode starts (3 digits each)</label>
        <textarea id="bp-list" name="prefixes" rows={3} className="input tnum" placeholder="637, 638, 641" required aria-describedby="bp-hint" />
        <p id="bp-hint" className="mt-1 text-xs text-ink-soft">Separate with commas, spaces or new lines. All of them get the zone, days and COD choice below.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <RuleFields id="bp" />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="overwrite" className="h-4 w-4 accent-leaf-700" />
        Overwrite areas already in the list
      </label>
      <Msg state={state} />
      <button className="btn-primary justify-self-start" disabled={pending}>{pending ? "Adding…" : "Add all"}</button>
    </form>
  );
}

export function EditPrefixRow({ row }: { row: { pincodePrefix: string; zone: string; codAllowed: boolean; etaDays: number } }) {
  const [state, onSubmit, pending] = useServerForm(savePincodePrefix);
  const [delState, onDelete, deleting] = useServerForm(deletePincodePrefix);
  const id = `ed-${row.pincodePrefix}`;
  return (
    <details className="group">
      <summary className="cursor-pointer text-sm font-semibold text-leaf-700 hover:underline">Edit<span className="sr-only"> {row.pincodePrefix}</span></summary>
      <div className="mt-2 grid w-[min(80vw,22rem)] gap-2">
        <form onSubmit={onSubmit} className="grid gap-2">
          <input type="hidden" name="mode" value="edit" />
          <input type="hidden" name="prefix" value={row.pincodePrefix} />
          <RuleFields id={id} zone={row.zone} cod={row.codAllowed} days={row.etaDays} />
          <Msg state={state} />
          <button className="btn-primary py-1.5" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        </form>
        <form
          onSubmit={(e) => {
            if (!confirm(`Remove ${row.pincodePrefix}? Pincodes starting ${row.pincodePrefix} will fall back to the national default.`)) {
              e.preventDefault();
              return;
            }
            onDelete(e);
          }}
        >
          <input type="hidden" name="prefix" value={row.pincodePrefix} />
          <button className="btn-ghost w-full py-1.5 text-red-700" disabled={deleting}>{deleting ? "Removing…" : `Remove ${row.pincodePrefix}`}</button>
        </form>
        <Msg state={delState} />
      </div>
    </details>
  );
}
