import { PRIORITY_LABEL, tagClass } from "@/lib/orders/orderTagStyle";

/** Order tag pills (orders list, order page, pack station). */
export function TagPills({ tags, className = "" }: { tags: { id: string; name: string; color: string }[]; className?: string }) {
  if (tags.length === 0) return null;
  return (
    <span className={`inline-flex flex-wrap gap-1 ${className}`}>
      {tags.map((t) => <span key={t.id} className={`pill !px-2 !py-0.5 text-xs ${tagClass(t.color)}`}>{t.name}</span>)}
    </span>
  );
}

/** Coloured priority marker; nothing for normal priority unless `showNormal`. */
export function PriorityMark({ priority, showNormal = false }: { priority: number; showNormal?: boolean }) {
  if (priority <= 0 && !showNormal) return null;
  const cls = priority >= 2 ? "bg-red-600 text-white" : priority === 1 ? "bg-grain-500 text-ink" : "bg-gray-100 text-ink-soft";
  return (
    <span className={`pill !px-2 !py-0.5 text-xs font-bold ${cls}`} title={`Priority: ${PRIORITY_LABEL[priority] ?? "Normal"}`}>
      <span aria-hidden>{priority >= 2 ? "▲▲ " : priority === 1 ? "▲ " : ""}</span>{PRIORITY_LABEL[priority] ?? "Normal"}
    </span>
  );
}
