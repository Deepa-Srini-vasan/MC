import Link from "next/link";

const TABS = [
  ["/admin/books", "Overview"],
  ["/admin/books/vouchers", "Expenses & vouchers"],
  ["/admin/books/bank", "Bank"],
  ["/admin/books/reports/profit-loss", "Reports"],
  ["/admin/books/accounts", "Chart of accounts"],
  ["/admin/books/settings", "Settings"],
] as const;

/** Tabs across the Accounts pages. */
export function BooksNav({ current, title, children }: { current: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">{title}</h1>
        <div className="flex flex-wrap gap-2">{children}</div>
      </div>
      <nav aria-label="Accounts" className="flex flex-wrap gap-1.5 border-b border-line pb-2">
        {TABS.map(([href, label]) => (
          <Link key={href} href={href} aria-current={current === href ? "page" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${current === href ? "bg-leaf-700 text-white" : "hover:bg-leaf-50"}`}>{label}</Link>
        ))}
      </nav>
    </div>
  );
}
