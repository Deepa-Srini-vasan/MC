"use server";

import crypto from "node:crypto";
import { headers } from "next/headers";
import { normalisePhone } from "@/lib/auth/auth";
import { clientIp, limitKey } from "@/lib/core/rateLimit";
import { submitPublicRequest } from "@/lib/core/privacy";
import { requestNumber } from "@/lib/core/privacyRules";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";

type Result = { error?: string; ok?: string } | undefined;

/** Public privacy request / grievance form (no account needed). Honeypot + per-IP and per-contact limits. */
export async function submitPrivacyRequest(_prev: Result, fd: FormData): Promise<Result> {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const ip = clientIp(await headers());
  if (limitKey("privacyRequest", `ip:${ip}`)) return { error: t("privacy.publicForm.errors.busy") };
  const res = await submitPublicRequest(
    {
      type: String(fd.get("type") ?? ""), name: String(fd.get("name") ?? ""), phone: String(fd.get("phone") ?? ""),
      email: String(fd.get("email") ?? ""), message: String(fd.get("message") ?? ""), website: String(fd.get("website") ?? ""),
    },
    normalisePhone,
  );
  // Bots that fill the hidden field get a normal-looking answer and nothing is stored.
  if ("bot" in res) return { ok: t("privacy.publicForm.sent", { number: requestNumber(crypto.randomBytes(6)), date: formatDate(new Date(Date.now() + 30 * 86_400_000), locale) }) };
  if ("error" in res) return { error: t(`privacy.publicForm.errors.${res.error}`) };
  return { ok: t("privacy.publicForm.sent", { number: res.request.number, date: formatDate(res.request.dueAt, locale) }) };
}
