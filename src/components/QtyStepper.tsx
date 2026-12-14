"use client";

import { useT } from "@/i18n/client";

export function QtyStepper({ value, onChange, max = 50 }: { value: number; onChange: (q: number) => void; max?: number }) {
  const t = useT();
  return (
    <div className="inline-flex items-center rounded-lg border border-line">
      <button type="button" className="h-8 w-8 text-lg leading-none hover:bg-leaf-50" onClick={() => onChange(value - 1)} aria-label={t("cart.qty.decrease")}>−</button>
      <span className="tnum w-8 text-center text-sm font-semibold" aria-live="polite">{value}</span>
      <button
        type="button"
        className="h-8 w-8 text-lg leading-none hover:bg-leaf-50 disabled:opacity-40"
        onClick={() => onChange(value + 1)}
        disabled={value >= Math.min(max, 50)}
        aria-label={t("cart.qty.increase")}
      >
        +
      </button>
    </div>
  );
}
