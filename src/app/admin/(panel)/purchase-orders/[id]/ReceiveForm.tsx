"use client";

import { useEffect, useState } from "react";
import { receivePO } from "../../../purchasingActions";
import { ActionForm } from "../../suppliers/ActionForm";

export type ReceiveLine = { id: string; description: string; sku: string | null; unit: string; qty: number; receivedQty: number; isPack: boolean; shelfLifeDays: number };
type Row = { qty: string; batch: string; mfg: string; exp: string; expTouched: boolean };

const plusDays = (ymd: string, days: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (isNaN(+d)) return "";
  return new Date(+d + days * 86_400_000).toISOString().slice(0, 10);
};

/** "Receive delivery": quantity arriving now per line, plus batch number and dates for pack sizes. */
export function ReceiveForm({ poId, lines, today, version, warehouses = [] }: { poId: string; lines: ReceiveLine[]; today: string; version: string; warehouses?: { id: string; code: string; name: string }[] }) {
  const open = lines.filter((l) => l.qty > l.receivedQty);
  const blank = () => Object.fromEntries(open.map((l) => [l.id, { qty: "", batch: "", mfg: "", exp: "", expTouched: false }])) as Record<string, Row>;
  const [rows, setRows] = useState<Record<string, Row>>(blank);
  // Received quantities changed (a delivery was saved): start the next delivery with an empty form.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setRows(blank()), [version]);
  const set = (id: string, patch: Partial<Row>) => setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }));
  const fillAll = () => setRows((r) => Object.fromEntries(open.map((l) => [l.id, { ...r[l.id], qty: String(l.qty - l.receivedQty) }])));

  return (
    <ActionForm action={receivePO} submitLabel="Receive into stock" pendingLabel="Receiving…" className="grid gap-3 px-5 py-4"
      confirmText="Add these quantities to stock? Pack sizes become new batches straight away.">
      <input type="hidden" name="id" value={poId} />
      {warehouses.length > 1 && (
        <div className="max-w-xs">
          <label className="label" htmlFor="rc-warehouse">Receive into</label>
          <select id="rc-warehouse" name="warehouseId" defaultValue={warehouses[0].id} className="input">
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
          </select>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-soft">Enter what arrived in this delivery. Leave a line empty if nothing came for it. Expiry fills in from the product&apos;s shelf life; change it if the pack says otherwise.</p>
        <button type="button" onClick={fillAll} className="text-sm font-semibold text-leaf-700 underline">Everything still due arrived</button>
      </div>
      <div className="divide-y divide-line rounded-xl border border-line">
        {open.map((l) => {
          const r = rows[l.id];
          const left = l.qty - l.receivedQty;
          const p = `rc-${l.id}`;
          const active = Number(r.qty) > 0;
          return (
            <fieldset key={l.id} className="grid gap-3 p-3 sm:grid-cols-12 sm:items-end">
              <legend className="sr-only">{l.description}</legend>
              <div className="sm:col-span-4">
                <p className="font-semibold">{l.description}</p>
                <p className="tnum text-xs text-ink-soft">{l.sku ? <span className="font-mono">{l.sku} · </span> : null}ordered {l.qty} {l.unit} · received {l.receivedQty} · <b>{left} to come</b></p>
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor={`${p}-q`}>Arrived now ({l.unit})</label>
                <input id={`${p}-q`} name={`qty_${l.id}`} type="number" min={0} max={left} step={1} inputMode="numeric" className="input tnum" value={r.qty} onChange={(e) => set(l.id, { qty: e.target.value })} />
              </div>
              {l.isPack ? (
                <>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor={`${p}-b`}>Batch no.</label>
                    <input id={`${p}-b`} name={`batch_${l.id}`} className="input font-mono uppercase" maxLength={40} value={r.batch} onChange={(e) => set(l.id, { batch: e.target.value })} required={active} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor={`${p}-m`}>Mfg date</label>
                    <input id={`${p}-m`} name={`mfg_${l.id}`} type="date" max={today} className="input" value={r.mfg} required={active}
                      onChange={(e) => set(l.id, { mfg: e.target.value, ...(r.expTouched ? {} : { exp: e.target.value ? plusDays(e.target.value, l.shelfLifeDays) : "" }) })} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor={`${p}-e`}>Expiry date</label>
                    <input id={`${p}-e`} name={`exp_${l.id}`} type="date" min={today} className="input" value={r.exp} required={active} aria-describedby={`${p}-eh`}
                      onChange={(e) => set(l.id, { exp: e.target.value, expTouched: true })} />
                    <p id={`${p}-eh`} className="mt-0.5 text-xs text-ink-faint">Shelf life {l.shelfLifeDays} days</p>
                  </div>
                </>
              ) : (
                <p className="text-xs text-ink-faint sm:col-span-6">Material line: only the quantity is recorded (not added to sellable stock).</p>
              )}
            </fieldset>
          );
        })}
      </div>
    </ActionForm>
  );
}
