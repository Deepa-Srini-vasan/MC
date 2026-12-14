"use client";

import Form from "next/form";
import { useT } from "@/i18n/client";

/** Sort dropdown: a GET form (works without JS) that submits itself when changed. */
export function SortSelect({ action, params, value, options }: { action: string; params: Record<string, string | undefined>; value: string; options: { v: string; l: string }[] }) {
  const t = useT();
  return (
    <Form action={action} scroll={false} className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      {Object.entries(params).map(([k, v]) => (k !== "sort" && v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label htmlFor="sort" className="shrink-0 text-sm text-ink-soft">{t("catalog.sort.label")}</label>
      <select id="sort" name="sort" defaultValue={value} key={value} className="input w-auto min-w-0 max-w-full py-1.5" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        {options.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
      </select>
      <noscript><button className="btn-ghost py-1.5">{t("catalog.sort.apply")}</button></noscript>
    </Form>
  );
}
