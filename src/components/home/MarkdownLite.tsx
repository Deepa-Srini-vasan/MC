import Link from "next/link";
import type { ReactNode } from "react";
import { isSafeHref } from "@/lib/content/homeSectionTypes";

/**
 * Tiny, safe Markdown subset for home page text (no HTML is ever injected):
 *   blank line = new paragraph, "- " = list item, **bold**, *italic*, [text](/link or https://…).
 */

export type MdBlock = { kind: "p"; text: string } | { kind: "ul"; items: string[] };

export function parseBlocks(src: string): MdBlock[] {
  const out: MdBlock[] = [];
  for (const chunk of src.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (lines.every((l) => /^[-*•]\s+/.test(l))) out.push({ kind: "ul", items: lines.map((l) => l.replace(/^[-*•]\s+/, "")) });
    else out.push({ kind: "p", text: lines.join(" ") });
  }
  return out;
}

const TOKEN = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)\s]+\))/g;

export function inline(text: string, linkClass = "font-bold underline decoration-2 underline-offset-2"): ReactNode[] {
  return text.split(TOKEN).filter(Boolean).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>;
    const m = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (m) {
      const [, label, href] = m;
      if (!isSafeHref(href)) return label;
      return href.startsWith("/") || href.startsWith("#")
        ? <Link key={i} href={href} className={linkClass}>{label}</Link>
        : <a key={i} href={href} className={linkClass} rel="noopener noreferrer" target="_blank">{label}</a>;
    }
    return part;
  });
}

/** Splits "**Title** — description" into its two halves (for tile lists). */
export function titledItem(item: string): { title: string; desc: string } | null {
  const m = item.match(/^\*\*([^*]+)\*\*\s*(?:[—–:-]\s*)?(.*)$/);
  return m ? { title: m[1], desc: m[2] } : null;
}

export function MarkdownLite({ src, className = "", pClass = "", linkClass }: { src: string; className?: string; pClass?: string; linkClass?: string }) {
  const blocks = parseBlocks(src);
  if (!blocks.length) return null;
  return (
    <div className={`grid gap-3 ${className}`}>
      {blocks.map((b, i) =>
        b.kind === "p" ? (
          <p key={i} className={pClass}>{inline(b.text, linkClass)}</p>
        ) : (
          <ul key={i} className={`grid list-disc gap-1 pl-5 ${pClass}`}>
            {b.items.map((it, j) => <li key={j}>{inline(it, linkClass)}</li>)}
          </ul>
        ),
      )}
    </div>
  );
}
