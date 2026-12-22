/**
 * Rules for Admin → Message templates (pure: no database, unit tested in messageTemplateEditor.test.ts).
 *
 * The code defaults live in src/lib/messaging/messageTemplates.ts. Staff can override, per message key, the
 * approved WhatsApp template name and language (plus Tamil / Hindi versions), the MSG91 / DLT ids,
 * the wording, and switch optional messages off. Variables ({{1}}, {{2}}…) and their order stay as in
 * code, because the code fills them.
 */
import type { ParamName, TemplateSpec } from "@/lib/messaging/messageTemplates";

export type TemplateOverride = {
  key: string;
  waName: string | null;
  waLanguage: string | null;
  taName: string | null;
  hiName: string | null;
  smsTemplateId: string | null;
  dltTemplateId: string | null;
  wording: string | null;
  isOff: boolean;
};

/** Messages that must always go out: login and delivery codes, safety, security and legal notices, paid gift cards. */
export const ALWAYS_ON = new Set([
  "login_otp", "delivery_otp", "batch_recall", "phone_changed", "staff_2fa_reset", "gift_card_received",
  "privacy_request_received", "privacy_request_update", "privacy_deletion_scheduled", "privacy_deletion_cancelled", "privacy_deletion_done",
]);
export const canSwitchOff = (key: string, spec?: TemplateSpec) => !ALWAYS_ON.has(key) && spec?.category !== "AUTHENTICATION";

export const MESSAGE_GROUPS: { title: string; match: (k: string) => boolean }[] = [
  { title: "Login", match: (k) => k === "login_otp" },
  { title: "Local delivery", match: (k) => k.includes("local") || k === "delivery_otp" },
  { title: "Orders", match: (k) => k.startsWith("order_") || k.startsWith("pay_") || k === "chat_reply" || k === "qa_answered" },
  { title: "Returns", match: (k) => k.startsWith("return_") },
  { title: "Subscriptions", match: (k) => k.startsWith("sub_") },
  { title: "Welcome and marketing", match: (k) => ["welcome", "broadcast", "birthday_bonus", "back_in_stock", "review_followup", "reorder_reminder"].includes(k) || k.startsWith("cart_reminder") },
  { title: "Loyalty, gift cards and wallet", match: (k) => ["points_earned", "referral_reward", "tier_upgrade"].includes(k) || k.startsWith("gift_card") || k === "wallet_credit" },
  { title: "Privacy and account", match: (k) => k.startsWith("privacy_") || k === "phone_changed" },
  { title: "Staff and business", match: (k) => k.startsWith("b2b_") || k.startsWith("staff_") || k === "stock_alert" },
  { title: "Other", match: () => true },
];

/** Keys grouped for the list page; each key appears once, in the first group that matches. */
export function groupKeys(keys: string[]) {
  const left = [...keys];
  const out: { title: string; keys: string[] }[] = [];
  for (const g of MESSAGE_GROUPS) {
    const mine = left.filter((k) => g.match(k));
    if (mine.length) out.push({ title: g.title, keys: mine });
    for (const k of mine) left.splice(left.indexOf(k), 1);
  }
  return out;
}

export const PARAM_LABEL: Record<ParamName, string> = {
  message: "the message text we write",
  code: "the code",
  orderNumber: "order number",
  returnNumber: "return number",
  link: "link",
  name: "customer's first name",
  points: "points",
  slot: "delivery slot",
};

/** Example values for test sends and for Meta's "sample content" box. */
export const PARAM_EXAMPLE: Record<ParamName, string> = {
  message: "This is a test message from Nutri Foodzee.",
  code: "123456",
  orderNumber: "NFZ-100123",
  returnNumber: "RET-1001",
  link: "https://nutrifoodzee.com/track",
  name: "Priya",
  points: "50",
  slot: "Thu 5 Dec, 4–7 pm",
};

const WA_NAME = /^[a-z0-9_]{1,512}$/;
const LANG = /^[a-z]{2,3}(_[A-Z]{2})?$/;
const MSG91_ID = /^[A-Za-z0-9]{8,40}$/;
const DLT_ID = /^\d{12,25}$/;

/** {{n}} numbers in order of appearance. */
export const placeholders = (s: string) => [...s.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]));

/** Problems with a wording for a template with `count` variables: it must use {{1}}…{{count}}, each at least once, nothing else. */
export function wordingProblem(wording: string, count: number): string | null {
  const t = wording.trim();
  if (!t) return null;
  if (t.length > 1024) return "Wording can be at most 1024 characters (WhatsApp's limit)";
  if (/\{\{(?!\s*\d+\s*\}\})/.test(t) || /\{(?!\{)[^}]*\}(?!\})/.test(t.replace(/\{\{\s*\d+\s*\}\}/g, ""))) return "Use variables only as {{1}}, {{2}}…";
  const used = new Set(placeholders(t));
  for (const n of used) if (n < 1 || n > count) return count ? `This message has ${count} variable${count === 1 ? "" : "s"}: use {{1}}${count > 1 ? `–{{${count}}}` : ""} only` : "This message has no variables: remove the {{…}}";
  for (let i = 1; i <= count; i++) if (!used.has(i)) return `Put {{${i}}} somewhere in the wording: the code fills it in`;
  return null;
}

/** Validates an edit; returns the cleaned fields or the first problem. */
export function cleanOverride(input: Record<string, string>, paramCount: number):
  { ok: Omit<TemplateOverride, "key" | "isOff"> } | { error: string } {
  const v = (k: string) => (input[k] ?? "").trim();
  const waName = v("waName").toLowerCase();
  const waLanguage = v("waLanguage");
  const taName = v("taName").toLowerCase();
  const hiName = v("hiName").toLowerCase();
  const smsTemplateId = v("smsTemplateId");
  const dltTemplateId = v("dltTemplateId");
  const wording = v("wording").replace(/\r\n/g, "\n");
  for (const [n, label] of [[waName, "WhatsApp template name"], [taName, "Tamil template name"], [hiName, "Hindi template name"]] as const) {
    if (n && !WA_NAME.test(n)) return { error: `${label}: use lowercase letters, digits and _ only, as in Meta` };
  }
  if (waLanguage && !LANG.test(waLanguage)) return { error: "Language code looks wrong: use the code Meta shows, like en or en_US" };
  if (smsTemplateId && !MSG91_ID.test(smsTemplateId)) return { error: "MSG91 template id: letters and digits, as shown in MSG91" };
  if (dltTemplateId && !DLT_ID.test(dltTemplateId)) return { error: "DLT template id: the 12–25 digit number from the DLT portal" };
  if (!!smsTemplateId !== !!dltTemplateId) return { error: "Enter both the MSG91 template id and its DLT template id, or neither" };
  const wp = wordingProblem(wording, paramCount);
  if (wp) return { error: wp };
  const n = (s: string) => s || null;
  return { ok: { waName: n(waName), waLanguage: n(waLanguage), taName: n(taName), hiName: n(hiName), smsTemplateId: n(smsTemplateId), dltTemplateId: n(dltTemplateId), wording: n(wording) } };
}

/** The spec with an override applied. Variables and category never change. */
export function applyOverride(spec: TemplateSpec, ov?: TemplateOverride | null): TemplateSpec {
  if (!ov) return spec;
  const params = spec.whatsapp?.params ?? spec.sms?.params ?? ["message"];
  return {
    ...spec,
    sample: ov.wording || spec.sample,
    whatsapp: spec.whatsapp || ov.waName
      ? { ...(spec.whatsapp ?? { params, language: "en" }), name: ov.waName || spec.whatsapp?.name || "", language: ov.waLanguage || spec.whatsapp?.language || "en", params: spec.whatsapp?.params ?? params }
      : undefined,
    sms: ov.smsTemplateId && ov.dltTemplateId ? { msg91TemplateId: ov.smsTemplateId, dltTemplateId: ov.dltTemplateId, params: spec.sms?.params ?? params } : spec.sms,
  };
}

/** Fills {{n}} with values (1-based). Unknown numbers stay as they are. */
export const fillWording = (wording: string, values: string[]) => wording.replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n: string) => values[Number(n) - 1] ?? m);

/** What staff see in the list: Off, Changed (has overrides) or Default. */
export function overrideState(ov?: TemplateOverride | null): "off" | "changed" | "default" {
  if (!ov) return "default";
  if (ov.isOff) return "off";
  return ov.waName || ov.waLanguage || ov.taName || ov.hiName || ov.smsTemplateId || ov.wording ? "changed" : "default";
}
