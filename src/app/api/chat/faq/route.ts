import { NextResponse } from "next/server";
import { publishedFaqs } from "@/lib/content/faq";
import { markdownToText } from "@/lib/core/markdown";
import { isLocale } from "@/i18n/config";

/**
 * Published Store FAQ answers as plain text, for the chat widget's "this might help" suggestions.
 * GET ?locale=en|ta|hi|te|ml|kn. Public content, so it may be cached briefly.
 */
export async function GET(req: Request) {
  const l = new URL(req.url).searchParams.get("locale");
  const groups = await publishedFaqs(isLocale(l) ? l : "en");
  const items = groups.flatMap((g) => g.items.map((i) => ({ id: i.id, question: i.question, answer: markdownToText(i.answer, 600) })));
  return NextResponse.json({ items }, { headers: { "Cache-Control": "public, max-age=300" } });
}
