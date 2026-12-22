import Link from "next/link";

export function B2BTabs({ active, counts }: { active: "accounts" | "quotes" | "leads"; counts?: { pending?: number; quotes?: number; leads?: number } }) {
  const tab = (key: string, href: string, label: string, n?: number) => (
    <Link href={href} className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm ${active === key ? "bg-white font-semibold shadow-sm" : "text-ink-soft hover:text-ink"}`}>
      {label}{n ? <span className="pill ml-1.5 bg-grain-500 px-1.5 text-ink">{n}</span> : null}
    </Link>
  );
  return (
    <nav className="no-scrollbar flex max-w-full justify-self-start gap-1 overflow-x-auto rounded-lg bg-white/60 p-1 ring-1 ring-line">
      {tab("accounts", "/admin/b2b", "Business accounts", counts?.pending)}
      {tab("quotes", "/admin/b2b/quotes", "Quotes", counts?.quotes)}
      {tab("leads", "/admin/b2b/leads", "Leads", counts?.leads)}
    </nav>
  );
}

export async function b2bCounts() {
  const { db } = await import("@/lib/core/db");
  const [pending, quotes, leads] = await Promise.all([
    db.businessAccount.count({ where: { status: "PENDING" } }),
    db.quote.count({ where: { status: "REQUESTED" } }),
    db.lead.count({ where: { status: "NEW" } }),
  ]);
  return { pending, quotes, leads };
}
