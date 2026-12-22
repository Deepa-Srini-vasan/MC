"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/core/db";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { parseRedirectLine } from "@/lib/content/redirectRules";
import { siteUrl } from "@/lib/core/site";
import type { FormResult } from "./orderActions";

const MAX_LINES = 2000;

async function guard() {
  const u = await requireStaff("settings");
  if (!u) throw new Error("You don't have access to redirects");
  if (u.mustChangePassword) throw new Error("Set your own password first");
  return u;
}

/** Adds or updates redirects from a pasted list or CSV: one "old address, new address" per line. */
export async function saveRedirects(_prev: FormResult | undefined, fd: FormData): Promise<FormResult> {
  try {
    const u = await guard();
    const file = fd.get("file");
    let text = String(fd.get("lines") ?? "");
    if (file instanceof File && file.size > 0) {
      if (file.size > 1024 * 1024) return { error: "The file is over 1 MB. Split it into smaller files." };
      text += "\n" + (await file.text());
    }
    const lines = text.replace(/^﻿/, "").split(/\r?\n/);
    if (lines.length > MAX_LINES) return { error: `Up to ${MAX_LINES} lines at a time, please.` };
    const host = new URL(siteUrl()).hostname;
    const errors: string[] = [];
    const pairs = new Map<string, string>();
    lines.forEach((l, i) => {
      // A heading row from a spreadsheet ("Old URL, New URL") is skipped.
      if (i === 0 && /^\s*(old|from|source|redirect)/i.test(l) && !/[/]/.test(l)) return;
      const r = parseRedirectLine(l, host);
      if (!r) return;
      if ("error" in r) errors.push(`Line ${i + 1}: ${r.error}`);
      else pairs.set(r.from, r.to);
    });
    if (errors.length) return { error: `Nothing was saved. ${errors.slice(0, 5).join(". ")}${errors.length > 5 ? ` (and ${errors.length - 5} more)` : ""}.` };
    if (!pairs.size) return { error: "Paste at least one line: old address, new address" };
    // A chain (a → b, b → c) would send people through two redirects; point them straight to the end.
    for (const [from, to] of pairs) {
      let end = to;
      for (let hops = 0; hops < 5 && pairs.has(end.split("?")[0].toLowerCase()); hops++) end = pairs.get(end.split("?")[0].toLowerCase())!;
      if (end.split("?")[0].toLowerCase() === from) return { error: `${from} ends up redirecting to itself. Check that line.` };
      pairs.set(from, end);
    }
    await db.$transaction([...pairs].map(([fromPath, toPath]) => db.redirect.upsert({ where: { fromPath }, update: { toPath }, create: { fromPath, toPath } })));
    await logActivity(u.phone, "settings", "saved redirects", { target: `${pairs.size} address${pairs.size === 1 ? "" : "es"}` });
    revalidatePath("/admin/redirects");
    return { ok: `Saved ${pairs.size} redirect${pairs.size === 1 ? "" : "s"}.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't save the redirects" };
  }
}

export async function deleteRedirect(fd: FormData) {
  const u = await guard();
  const id = String(fd.get("id") ?? "");
  const r = await db.redirect.delete({ where: { id } }).catch(() => null);
  if (r) await logActivity(u.phone, "settings", "deleted a redirect", { target: r.fromPath });
  revalidatePath("/admin/redirects");
}
