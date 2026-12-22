"use client";

import { useServerForm } from "@/components/useServerForm";
import { saveSettings } from "../../actions";
import { settingRule, type SettingKey } from "@/lib/core/settingRules";

export type SettingRow = { key: SettingKey; label: string; hint: string; value: number };

// The old labels carried the number codes ("(1 = on, 0 = off)"); with menus they're not needed.
const plainLabel = (l: string) => l.replace(/\s*\((?:1 = on, 0 = off|0, 1 or 2|0, 1, 2 or 3|0 = Razorpay, 1 = Cashfree)\)/, "");

export function SettingsForm({ rows }: { rows: SettingRow[] }) {
  const [state, onSubmit, pending] = useServerForm(saveSettings);
  const codOff = rows.find((r) => r.key === "codMaxOrderPaise")?.value === 0;
  return (
    <form onSubmit={onSubmit} className="card grid gap-x-10 gap-y-4 p-6 pb-0 xl:grid-cols-2" aria-busy={pending}>
      {codOff && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 xl:col-span-2">
          <b>Cash on delivery is switched off for every order</b>, because “Max order value for COD” is ₹0. To offer COD, set it to the
          largest order you accept as COD, for example ₹3,000.
        </p>
      )}
      {rows.map(({ key, label, hint, value }) => {
        const rule = settingRule(key);
        const name = plainLabel(label);
        return (
          <div key={key} className="grid gap-1 sm:grid-cols-[1fr_180px] sm:items-center">
            <div>
              <label htmlFor={key} className="font-semibold">{name}</label>
              <p className="text-xs text-ink-soft">{hint}</p>
            </div>
            <input type="hidden" name={`label:${key}`} value={name} />
            {rule.kind === "onOff" ? (
              <select id={key} name={key} defaultValue={String(value)} className="input">
                <option value="1">On</option>
                <option value="0">Off</option>
              </select>
            ) : rule.kind === "choice" ? (
              <select id={key} name={key} defaultValue={String(value)} className="input">
                {rule.options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
              </select>
            ) : (
              <input
                id={key}
                name={key}
                type="number"
                required
                min={rule.min}
                max={rule.max}
                step={rule.whole ? 1 : 0.01}
                defaultValue={value}
                className="input tnum"
              />
            )}
          </div>
        );
      })}
      <div className="sticky bottom-0 -mx-6 grid gap-2 border-t border-line bg-white/95 px-6 py-3 backdrop-blur xl:col-span-2">
        {state?.errors && (
          <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
            <b>Nothing was saved. Please fix:</b>
            <ul className="ml-5 list-disc">{state.errors.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
        <div className="flex items-center gap-3">
          <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Save settings"}</button>
          {!state?.errors && state?.message && <span role="status" className="text-sm text-leaf-700">✓ {state.message}</span>}
        </div>
      </div>
    </form>
  );
}
