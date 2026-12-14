import type { Metadata } from "next";

export const metadata: Metadata = { title: { default: "Print", template: "%s · Print" }, robots: { index: false } };
export const dynamic = "force-dynamic";

/** Bare layout for printable documents: no admin sidebar or store chrome. Each page checks staff access itself. */
export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-white text-ink print:min-h-0">{children}</div>;
}
