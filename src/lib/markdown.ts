import { createElement, Fragment, type ReactNode } from "react";

/**
 * Markdown-lite for recipes and blog posts. Builds React elements (never an HTML string), so
 * anything a writer types, including "<script>", is shown as plain text. Supported:
 *   # / ## / ### headings · paragraphs (blank line between) · line breaks inside a paragraph
 *   - or * bullet lists · 1. numbered lists · > quotes · --- divider
 *   **bold** · *italic* or _italic_ · `code` · [text](https://… or /path or #anchor)
 * Links to anything else (javascript:, data:, mailto:…) are shown as their text only.
 * Safe to use in client components (the admin's live preview) and server components.
 */

export type Block =
  | { t: "h"; level: 2 | 3 | 4; text: string }
  | { t: "p"; lines: string[] }
  | { t: "ul" | "ol"; items: string[] }
  | { t: "quote"; lines: string[] }
  | { t: "hr" };

const MAX_INPUT = 50_000;

export function parseBlocks(src: string): Block[] {
  const lines = src.slice(0, MAX_INPUT).replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { i++; continue; }
    const h = /^(#{1,3})\s+(.+?)\s*#*$/.exec(trimmed);
    if (h) {
      // "#" becomes h2: the page title is the only h1.
      blocks.push({ t: "h", level: (h[1].length + 1) as 2 | 3 | 4, text: h[2] });
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) { blocks.push({ t: "hr" }); i++; continue; }
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) items.push(lines[i++].trim().replace(/^[-*+]\s+/, ""));
      blocks.push({ t: "ul", items });
      continue;
    }
    if (/^\d{1,3}[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d{1,3}[.)]\s+/.test(lines[i].trim())) items.push(lines[i++].trim().replace(/^\d{1,3}[.)]\s+/, ""));
      blocks.push({ t: "ol", items });
      continue;
    }
    if (trimmed.startsWith(">")) {
      const q: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) q.push(lines[i++].trim().replace(/^>\s?/, ""));
      blocks.push({ t: "quote", lines: q });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length) {
      const l = lines[i].trim();
      if (!l || /^#{1,3}\s/.test(l) || /^[-*+]\s+/.test(l) || /^\d{1,3}[.)]\s+/.test(l) || l.startsWith(">") || /^(-{3,}|\*{3,}|_{3,})$/.test(l)) break;
      para.push(l);
      i++;
    }
    blocks.push({ t: "p", lines: para });
  }
  return blocks;
}

/** Only http(s) URLs, site-relative paths and in-page anchors are linked. */
export function safeHref(raw: string): string | null {
  const u = raw.trim();
  if (/^https?:\/\/[^\s"'<>]+$/i.test(u)) return u;
  if (/^\/(?!\/)[^\s"'<>]*$/.test(u)) return u; // "/recipes", but not "//evil.com"
  if (/^#[\w-]+$/.test(u)) return u;
  return null;
}

const INLINE = /\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+?)\*\*|`([^`\n]+)`|\*([^*\n]+?)\*|(?<![\w])_([^_\n]+?)_(?![\w])/;

function inline(text: string, key = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) { out.push(rest); break; }
    if (m.index > 0) out.push(rest.slice(0, m.index));
    const k = `${key}-${n++}`;
    if (m[1] !== undefined) {
      const href = safeHref(m[2]);
      if (!href) out.push(...inline(m[1], k));
      else {
        const external = /^https?:/i.test(href);
        out.push(
          createElement(
            "a",
            { key: k, href, className: "font-bold text-leaf-700 underline underline-offset-2 hover:text-leaf-800", ...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {}) },
            ...inline(m[1], k),
            ...(external ? [createElement("span", { key: "sr", className: "sr-only" }, " (opens in a new tab)")] : []),
          ),
        );
      }
    } else if (m[3] !== undefined) out.push(createElement("strong", { key: k }, ...inline(m[3], k)));
    else if (m[4] !== undefined) out.push(createElement("code", { key: k, className: "rounded bg-grain-50 px-1 py-0.5 text-[.9em]" }, m[4]));
    else out.push(createElement("em", { key: k }, ...inline(m[5] ?? m[6] ?? "", k)));
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

/** Inline formatting only (bold, italic, links): for one-line fields like recipe steps. */
export function renderInline(text: string): ReactNode {
  return createElement(Fragment, null, ...inline(text));
}

export function renderMarkdown(src: string): ReactNode {
  const blocks = parseBlocks(src ?? "");
  return createElement(
    Fragment,
    null,
    ...blocks.map((b, i) => {
      const k = `b${i}`;
      switch (b.t) {
        case "h":
          return createElement(`h${b.level}`, { key: k, className: b.level === 2 ? "mt-6 text-2xl font-bold" : b.level === 3 ? "mt-4 text-xl font-bold" : "mt-3 text-lg font-bold" }, ...inline(b.text, k));
        case "hr":
          return createElement("hr", { key: k, className: "my-6 border-t-2 border-dashed border-grain-300" });
        case "ul":
        case "ol":
          return createElement(
            b.t,
            { key: k, className: `${b.t === "ul" ? "list-disc" : "list-decimal"} grid gap-1.5 pl-6` },
            ...b.items.map((it, j) => createElement("li", { key: `${k}-${j}` }, ...inline(it, `${k}-${j}`))),
          );
        case "quote":
          return createElement(
            "blockquote",
            { key: k, className: "rounded-2xl border-l-4 border-grain-500 bg-grain-50 px-4 py-3 italic text-ink-soft" },
            ...b.lines.flatMap((l, j) => [...(j ? [createElement("br", { key: `${k}-br${j}` })] : []), ...inline(l, `${k}-${j}`)]),
          );
        default:
          return createElement(
            "p",
            { key: k },
            ...b.lines.flatMap((l, j) => [...(j ? [createElement("br", { key: `${k}-br${j}` })] : []), ...inline(l, `${k}-${j}`)]),
          );
      }
    }),
  );
}

/** Plain text (formatting removed), e.g. for meta descriptions. */
export function markdownToText(src: string, max = 300) {
  const t = (src ?? "")
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, "$1")
    .replace(/[*_`>#]+/g, "")
    .replace(/^\s*[-+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, "") + "…" : t;
}
