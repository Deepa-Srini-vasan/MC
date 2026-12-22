import Link from "next/link";
import { rupees } from "@/lib/core/money";
import type { Table } from "@/lib/finance/booksReports";

const money = (v: number) => (v < 0 ? `(${rupees(-v, { decimals: true })})` : rupees(v, { decimals: true }));

/** Renders a books report table (see src/lib/finance/booksReports.ts). Negative amounts in brackets. */
export function ReportTable({ t }: { t: Table }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-leaf-50 text-left text-xs text-ink-soft">
          <tr>{t.head.map((h, i) => <th key={i} className={`p-2.5 ${t.money.includes(i) ? "text-right" : ""}`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {t.rows.map((r, ri) => (
            <tr key={ri} className={`border-t border-line ${r.bold ? "bg-paper font-bold" : ""} ${r.muted ? "text-ink-soft" : ""}`}>
              {r.cells.map((c, ci) => {
                const text = c === null || c === "" ? "" : typeof c === "number" && t.money.includes(ci) ? money(c) : String(c);
                const content = ci === 0 && r.href && text ? <Link href={r.href} className="underline decoration-line underline-offset-2 hover:text-leaf-700">{text}</Link> : text;
                return <td key={ci} className={`p-2.5 align-top ${t.money.includes(ci) ? "tnum whitespace-nowrap text-right" : ""} ${ci === 0 && r.indent ? "pl-7" : ""}`}>{content}</td>;
              })}
            </tr>
          ))}
          {!t.rows.length && <tr><td colSpan={t.head.length} className="p-6 text-center text-ink-soft">Nothing in this period.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
