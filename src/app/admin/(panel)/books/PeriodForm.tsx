import { fyOf } from "@/lib/finance/booksReports";
import { istDay } from "@/lib/finance/reports";

/** From / to picker with quick financial-year and month links (a plain GET form). */
export function PeriodForm({ path, from, to, extra = {}, single }: { path: string; from: string; to: string; extra?: Record<string, string>; single?: boolean }) {
  const today = istDay(new Date());
  const fy = fyOf(today), lastFy = fyOf(`${Number(fy.from.slice(0, 4)) - 1}-06-01`);
  const month = today.slice(0, 7);
  const q = (f: string, t: string) => `${path}?${new URLSearchParams({ ...extra, from: f, to: t > today ? today : t })}`;
  return (
    <form action={path} className="flex flex-wrap items-end gap-2 text-sm">
      {Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {!single && <label className="grid gap-1"><span className="text-xs text-ink-soft">From</span><input type="date" name="from" defaultValue={from} className="input py-1.5" /></label>}
      <label className="grid gap-1"><span className="text-xs text-ink-soft">{single ? "As on" : "To"}</span><input type="date" name="to" defaultValue={to} className="input py-1.5" /></label>
      {single && <input type="hidden" name="from" value={from} />}
      <button className="btn-ghost py-1.5">Show</button>
      <span className="flex flex-wrap gap-1.5 pb-1.5 text-xs">
        <a className="underline" href={q(fy.from, fy.to)}>{fy.label}</a>
        <a className="underline" href={q(lastFy.from, lastFy.to)}>{lastFy.label}</a>
        {!single && <a className="underline" href={q(`${month}-01`, today)}>This month</a>}
      </span>
    </form>
  );
}
