import type { MessageTemplate } from "@prisma/client";
import { db } from "@/lib/core/db";
import { MESSAGE_TEMPLATES, templateFor, WHATSAPP_TRANSLATIONS, type TemplateSpec } from "@/lib/messaging/messageTemplates";
import { applyOverride, canSwitchOff, type TemplateOverride } from "@/lib/messaging/messageTemplateRules";

/**
 * Admin → Message templates overrides, read by notify(). Cached briefly so a burst of messages
 * doesn't query the table each time; saving in the admin clears the cache on that server.
 */
const TTL_MS = 30_000;
let cache: { at: number; rows: Map<string, MessageTemplate> } | null = null;

export function clearOverrideCache() {
  cache = null;
}

export async function allOverrides(): Promise<Map<string, MessageTemplate>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.rows;
  const rows = await db.messageTemplate.findMany().catch(() => []);
  cache = { at: Date.now(), rows: new Map(rows.map((r) => [r.key, r])) };
  return cache.rows;
}

/** "broadcast:abc" and "broadcast_test" share the "broadcast" entry. */
export const baseKey = (template: string) => (template.startsWith("broadcast:") || template === "broadcast_test" ? "broadcast" : template);

export type Effective = { key: string; spec: TemplateSpec | undefined; override: TemplateOverride | null; off: boolean };

export async function effectiveTemplate(template: string): Promise<Effective> {
  const key = baseKey(template);
  const base = templateFor(template);
  if (!base) return { key, spec: undefined, override: null, off: false };
  const override = (await allOverrides()).get(key) ?? null;
  return { key, spec: applyOverride(base, override), override, off: !!override?.isOff && canSwitchOff(key, base) };
}

/** WhatsApp template for the customer's language: an admin-set Tamil / Hindi name first, then the code list, else English. */
export function whatsappFor(eff: Effective, language?: string | null) {
  const base = eff.spec?.whatsapp;
  if (!base?.name) return undefined;
  const lang = language === "ta" || language === "hi" ? language : null;
  if (!lang) return base;
  const adminName = lang === "ta" ? eff.override?.taName : eff.override?.hiName;
  if (adminName) return { ...base, name: adminName, language: lang };
  const tr = WHATSAPP_TRANSLATIONS[eff.key]?.[lang];
  return tr ? { ...base, name: tr.name, language: tr.language } : base;
}

/** Whether any message has a translated template, so notify() needs to look up the customer's language. */
export async function anyTranslations() {
  if (Object.keys(WHATSAPP_TRANSLATIONS).length) return true;
  for (const o of (await allOverrides()).values()) if (o.taName || o.hiName) return true;
  return false;
}

export const ALL_KEYS = Object.keys(MESSAGE_TEMPLATES);
