"use client";

import { useId, useState } from "react";
import { RULE_LABEL, SEGMENT_PRESETS as PRESETS, type RuleType, type Segment, type SegmentRule } from "@/lib/marketing/segmentRules";

const TIERS = { MEMBER: "Member", SILVER: "Silver", GOLD: "Gold", PLATINUM: "Platinum" } as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type Option = { id: string; name: string };
export type Choices = { products: Option[]; categories: Option[]; diet: Record<string, string>; kids: Record<string, string>; languages: Record<string, string> };

function newRule(type: RuleType): SegmentRule {
  switch (type) {
    case "tier": return { type, tiers: ["GOLD"] };
    case "orders": return { type, min: 1 };
    case "lastOrder": return { type, olderThanDays: 60 };
    case "spend": return { type, minPaise: 100000 };
    case "bought": return { type, productIds: [], categoryIds: [], keywords: [] };
    case "notBought": return { type, productIds: [], categoryIds: [], keywords: [], withinDays: 45 };
    case "neverOrdered": return { type };
    case "location": return { type, pincodePrefixes: [], states: [] };
    case "diet": return { type, prefs: [] };
    case "kids": return { type, ages: [] };
    case "birthdayMonth": return { type, month: 0 };
    case "language": return { type, languages: [] };
    case "subscribed": return { type, value: true };
  }
}

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const num = (v: string) => (v.trim() === "" ? undefined : Math.max(0, Math.floor(Number(v))) || 0);
const csv = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);

function Checks({ legend, options, value, onChange }: { legend: string; options: Record<string, string>; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-only">{legend}</legend>
      {Object.entries(options).map(([k, l]) => (
        <label key={k} className={`pill cursor-pointer gap-1.5 border ${value.includes(k) ? "border-leaf-500 bg-leaf-100 text-leaf-800" : "border-line bg-white text-ink-soft"}`}>
          <input type="checkbox" className="accent-leaf-700" checked={value.includes(k)} onChange={() => onChange(toggle(value, k))} />
          {l}
        </label>
      ))}
    </fieldset>
  );
}

function NumberField({ label, value, onChange, suffix, step }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; suffix?: string; step?: string }) {
  const id = useId();
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs font-semibold text-ink-soft">{label}</label>
      <div className="flex items-center gap-1.5">
        <input id={id} type="number" min={0} step={step} inputMode="numeric" className="input tnum w-28" value={value ?? ""} onChange={(e) => onChange(num(e.target.value))} />
        {suffix && <span className="text-sm text-ink-soft">{suffix}</span>}
      </div>
    </div>
  );
}

function ProductPicker({ rule, onChange, choices }: { rule: Extract<SegmentRule, { type: "bought" | "notBought" }>; onChange: (r: SegmentRule) => void; choices: Choices }) {
  const [q, setQ] = useState("");
  const id = useId();
  const shown = choices.products.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <label htmlFor={`${id}-kw`} className="text-xs font-semibold text-ink-soft">Product name or millet contains (comma-separated)</label>
        <input id={`${id}-kw`} className="input" placeholder="ragi, foxtail" defaultValue={rule.keywords.filter((k, i, a) => a.findIndex((x) => x.toLowerCase() === k.toLowerCase()) === i).join(", ")}
          onBlur={(e) => onChange({ ...rule, keywords: csv(e.target.value) })} />
      </div>
      {choices.categories.length > 0 && (
        <div className="grid gap-1">
          <span className="text-xs font-semibold text-ink-soft">Categories</span>
          <Checks legend="Categories" options={Object.fromEntries(choices.categories.map((c) => [c.id, c.name]))} value={rule.categoryIds} onChange={(v) => onChange({ ...rule, categoryIds: v })} />
        </div>
      )}
      <div className="grid gap-1">
        <label htmlFor={`${id}-q`} className="text-xs font-semibold text-ink-soft">Products {rule.productIds.length > 0 && `(${rule.productIds.length} chosen)`}</label>
        <input id={`${id}-q`} className="input" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="max-h-40 overflow-y-auto rounded-xl border border-line bg-white p-2 text-sm">
          {shown.map((p) => (
            <li key={p.id}>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 hover:bg-leaf-50">
                <input type="checkbox" className="accent-leaf-700" checked={rule.productIds.includes(p.id)} onChange={() => onChange({ ...rule, productIds: toggle(rule.productIds, p.id) })} />
                {p.name}
              </label>
            </li>
          ))}
          {shown.length === 0 && <li className="px-2 py-1 text-ink-faint">No products match.</li>}
        </ul>
      </div>
      <NumberField label={rule.type === "bought" ? "Only in the last (days, empty = ever)" : "In the last (days, empty = ever)"} value={rule.withinDays} onChange={(v) => onChange({ ...rule, withinDays: v || undefined })} suffix="days" />
    </div>
  );
}

function RuleFields({ rule, onChange, choices }: { rule: SegmentRule; onChange: (r: SegmentRule) => void; choices: Choices }) {
  switch (rule.type) {
    case "tier":
      return <Checks legend="Tiers" options={TIERS} value={rule.tiers} onChange={(v) => onChange({ ...rule, tiers: v as typeof rule.tiers })} />;
    case "orders":
      return <div className="flex flex-wrap gap-3"><NumberField label="At least" value={rule.min} onChange={(v) => onChange({ ...rule, min: v })} suffix="orders" /><NumberField label="At most (empty = no limit)" value={rule.max} onChange={(v) => onChange({ ...rule, max: v })} suffix="orders" /></div>;
    case "lastOrder":
      return (
        <div className="flex flex-wrap gap-3">
          <NumberField label="Last order more than" value={rule.olderThanDays} onChange={(v) => onChange({ ...rule, olderThanDays: v || undefined })} suffix="days ago" />
          <NumberField label="…and within the last" value={rule.withinDays} onChange={(v) => onChange({ ...rule, withinDays: v || undefined })} suffix="days" />
        </div>
      );
    case "spend":
      return (
        <div className="flex flex-wrap gap-3">
          <NumberField label="At least ₹" value={rule.minPaise == null ? undefined : rule.minPaise / 100} onChange={(v) => onChange({ ...rule, minPaise: v == null ? undefined : v * 100 })} />
          <NumberField label="At most ₹ (empty = no limit)" value={rule.maxPaise == null ? undefined : rule.maxPaise / 100} onChange={(v) => onChange({ ...rule, maxPaise: v == null ? undefined : v * 100 })} />
        </div>
      );
    case "bought":
    case "notBought":
      return <ProductPicker rule={rule} onChange={onChange} choices={choices} />;
    case "neverOrdered":
      return <p className="text-sm text-ink-soft">Customers with an account but no confirmed order yet.</p>;
    case "location":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-semibold text-ink-soft">Pincode starts with (comma-separated)
            <input className="input font-normal" inputMode="numeric" placeholder="600, 641" defaultValue={rule.pincodePrefixes.join(", ")} onBlur={(e) => onChange({ ...rule, pincodePrefixes: csv(e.target.value).filter((p) => /^\d{1,6}$/.test(p)) })} />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-ink-soft">States (comma-separated)
            <input className="input font-normal" placeholder="Tamil Nadu, Karnataka" defaultValue={rule.states.join(", ")} onBlur={(e) => onChange({ ...rule, states: csv(e.target.value) })} />
          </label>
          <p className="text-xs text-ink-faint sm:col-span-2">Matches a saved address or any delivery address used before. Either list can match.</p>
        </div>
      );
    case "diet":
      return <Checks legend="Diet preferences" options={choices.diet} value={rule.prefs} onChange={(v) => onChange({ ...rule, prefs: v })} />;
    case "kids":
      return <Checks legend="Kids' age groups" options={choices.kids} value={rule.ages} onChange={(v) => onChange({ ...rule, ages: v })} />;
    case "language":
      return <Checks legend="Languages" options={choices.languages} value={rule.languages} onChange={(v) => onChange({ ...rule, languages: v })} />;
    case "birthdayMonth":
      return (
        <label className="grid gap-1 text-xs font-semibold text-ink-soft">Month
          <select className="input w-56 font-normal" value={rule.month} onChange={(e) => onChange({ ...rule, month: Number(e.target.value) })}>
            <option value={0}>The month it&apos;s sent</option>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </label>
      );
    case "subscribed":
      return (
        <label className="grid gap-1 text-xs font-semibold text-ink-soft">Has an active subscription?
          <select className="input w-56 font-normal" value={rule.value ? "yes" : "no"} onChange={(e) => onChange({ ...rule, value: e.target.value === "yes" })}>
            <option value="yes">Yes, subscribed</option>
            <option value="no">No subscription</option>
          </select>
        </label>
      );
  }
}

export function SegmentBuilder({ value, onChange, choices, disabled }: { value: Segment; onChange: (s: Segment) => void; choices: Choices; disabled?: boolean }) {
  const [adding, setAdding] = useState<RuleType>("lastOrder");
  // Bumped when rules are replaced or removed so rows with typed-in text remount with the right values
  const [gen, setGen] = useState(0);
  const addId = useId();
  const setRule = (i: number, r: SegmentRule) => onChange({ ...value, rules: value.rules.map((x, j) => (j === i ? r : x)) });
  return (
    <fieldset disabled={disabled} className="grid gap-4">
      <legend className="sr-only">Who gets it</legend>
      <div className="grid gap-2">
        <p className="text-sm font-semibold">Start from a saved audience</p>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button key={p.key} type="button" title={p.hint} onClick={() => { setGen((g) => g + 1); onChange(structuredClone(p.segment)); }} className="btn-ghost px-3 py-1.5 text-xs">{p.label}</button>
          ))}
          <button type="button" onClick={() => { setGen((g) => g + 1); onChange({ ...value, rules: [] }); }} className="btn-ghost px-3 py-1.5 text-xs">Everyone</button>
        </div>
      </div>

      {value.rules.length === 0 && <p className="rounded-xl bg-leaf-50 p-3 text-sm text-ink-soft">No rules: every customer who accepts offers.</p>}
      <ol className="grid gap-3">
        {value.rules.map((r, i) => (
          <li key={`${gen}-${i}-${r.type}`} className="grid gap-3 rounded-2xl border border-line bg-white p-3 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold">
                {i > 0 && <span className="pill mr-2 bg-grain-100 text-grain-700">AND</span>}
                {RULE_LABEL[r.type]}
              </p>
              <button type="button" onClick={() => { setGen((g) => g + 1); onChange({ ...value, rules: value.rules.filter((_, j) => j !== i) }); }} className="rounded-full px-2 py-1 text-sm text-red-700 hover:bg-red-50" aria-label={`Remove rule: ${RULE_LABEL[r.type]}`}>Remove</button>
            </div>
            <RuleFields rule={r} onChange={(nr) => setRule(i, nr)} choices={choices} />
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1">
          <label htmlFor={addId} className="text-xs font-semibold text-ink-soft">Add a rule</label>
          <select id={addId} className="input w-64" value={adding} onChange={(e) => setAdding(e.target.value as RuleType)}>
            {(Object.keys(RULE_LABEL) as RuleType[]).map((t) => <option key={t} value={t}>{RULE_LABEL[t]}</option>)}
          </select>
        </div>
        <button type="button" className="btn-ghost" disabled={value.rules.length >= 20} onClick={() => onChange({ ...value, rules: [...value.rules, newRule(adding)] })}>+ Add rule</button>
      </div>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 accent-leaf-700" checked={value.includeB2B} onChange={(e) => onChange({ ...value, includeB2B: e.target.checked })} />
        <span>Include business (B2B) buyers <span className="block text-xs text-ink-soft">Off by default. Opted-out, blocked and staff accounts, and numbers that aren&apos;t valid mobiles, are always left out.</span></span>
      </label>
    </fieldset>
  );
}
