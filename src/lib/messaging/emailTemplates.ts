import { parseBlocks, safeHref } from "@/lib/core/markdown";

/**
 * Store emails: the built-in wording for each email, the variables it can use, and the renderer that
 * turns a template into a branded HTML email plus a plain-text copy. No database access here, so the
 * admin editor's live preview (a client component) and the sender (src/lib/messaging/email.ts) render the same way.
 *
 * Wording is "markdown-lite" (see src/lib/core/markdown.ts): **bold**, *italic*, [links](https://…), lists,
 * > quotes, # headings. Variables are written {{name}}. A variable's value is always shown as plain text
 * (a customer can't put a link or formatting into their name), and only link variables may be used as
 * a link address.
 */

export type EmailVar = "name" | "orderNumber" | "total" | "link" | "storeUrl";

export type EmailDef = {
  label: string;
  /** When it is sent, for the admin list. */
  when: string;
  /** Offers / reminders: never sent to customers who opted out, and carries an unsubscribe link. */
  marketing: boolean;
  vars: EmailVar[];
  subject: string;
  preheader: string;
  body: string;
  buttonText: string;
  buttonLink: string;
};

export type EmailContent = Pick<EmailDef, "subject" | "preheader" | "body" | "buttonText" | "buttonLink">;

export const VAR_HELP: Record<EmailVar, { label: string; sample: string; url?: true }> = {
  name: { label: "Customer's first name (or “there”)", sample: "Priya" },
  orderNumber: { label: "Order number", sample: "MC-10482" },
  total: { label: "Order total", sample: "₹1,248.00" },
  link: { label: "The main link for this email (order page, tracking…)", sample: "/order/MC-10482", url: true },
  storeUrl: { label: "Store address", sample: "/", url: true },
};

const ORDER_VARS: EmailVar[] = ["name", "orderNumber", "total", "link", "storeUrl"];

export const EMAIL_DEFS = {
  welcome: {
    label: "Welcome",
    when: "Shortly after someone creates an account (sent with the WhatsApp welcome).",
    marketing: true,
    vars: ["name", "storeUrl"],
    subject: "Welcome to Nutri Foodzee, {{name}}! 🌾",
    preheader: "Tasty millet food for the whole family, made in Tiruchengode.",
    body: [
      "Hi {{name}},",
      "",
      "Welcome to **Nutri Foodzee**! We make millet noodles, pasta, muesli, health mixes and snacks that kids actually ask for again.",
      "",
      "Here's how to get started:",
      "- Pick a **starter box** to try a few favourites",
      "- Earn **Club points** on every order and use them next time",
      "- Find easy millet recipes on our blog",
      "",
      "Questions? Just reply to this email and our team will help.",
    ].join("\n"),
    buttonText: "Start shopping",
    buttonLink: "{{storeUrl}}",
  },
  welcome_followup: {
    label: "Welcome follow-up",
    when: "A few days after sign-up, only if they haven't ordered yet (days set in Settings).",
    marketing: true,
    vars: ["name", "storeUrl"],
    subject: "{{name}}, a few family favourites to try",
    preheader: "Our most-loved millet foods, picked for first-timers.",
    body: [
      "Hi {{name}},",
      "",
      "Not sure where to start? These are the packs families reorder the most:",
      "1. **Millet noodles**: ready in 5 minutes, no maida",
      "2. **Millet muesli**: a crunchy breakfast with no refined sugar",
      "3. **Health mix**: a warm drink for kids and grandparents alike",
      "",
      "> Tip: orders above the free-delivery value ship free.",
    ].join("\n"),
    buttonText: "See best-sellers",
    buttonLink: "{{storeUrl}}",
  },
  order_confirmed: {
    label: "Order confirmed",
    when: "When an order is confirmed (paid online, or cash on delivery confirmed).",
    marketing: false,
    vars: ORDER_VARS,
    subject: "Your order {{orderNumber}} is confirmed",
    preheader: "Thank you! We're getting your order ready.",
    body: "Hi {{name}},\n\nThank you for your order **{{orderNumber}}** ({{total}}). We're getting it ready and will let you know when it ships.",
    buttonText: "View your order",
    buttonLink: "{{link}}",
  },
  order_shipped: {
    label: "Order shipped",
    when: "When the courier picks up the order.",
    marketing: false,
    vars: ORDER_VARS,
    subject: "Your order {{orderNumber}} is on its way 🚚",
    preheader: "Track your parcel any time.",
    body: "Hi {{name}},\n\nGood news: your order **{{orderNumber}}** has shipped. You can track it any time with the button below.",
    buttonText: "Track your order",
    buttonLink: "{{link}}",
  },
  order_delivered: {
    label: "Order delivered",
    when: "When the order is delivered.",
    marketing: false,
    vars: ORDER_VARS,
    subject: "Your order {{orderNumber}} was delivered",
    preheader: "Enjoy! Tell us how you liked it.",
    body: "Hi {{name}},\n\nYour order **{{orderNumber}}** was delivered. We hope the family enjoys it!\n\nIf anything isn't right, reply to this email and we'll sort it out.",
    buttonText: "View your order",
    buttonLink: "{{link}}",
  },
  order_cancelled: {
    label: "Order cancelled",
    when: "When an order is cancelled.",
    marketing: false,
    vars: ORDER_VARS,
    subject: "Your order {{orderNumber}} has been cancelled",
    preheader: "Any payment comes back to you.",
    body: "Hi {{name}},\n\nYour order **{{orderNumber}}** has been cancelled. If you paid anything, it comes back to you: wallet refunds are instant, UPI/card/bank refunds take 5–7 working days.",
    buttonText: "View your order",
    buttonLink: "{{link}}",
  },
  order_refunded: {
    label: "Refund processed",
    when: "When a refund for an order is processed.",
    marketing: false,
    vars: ORDER_VARS,
    subject: "Refund for order {{orderNumber}} processed",
    preheader: "Your money is on its way back.",
    body: "Hi {{name}},\n\nThe refund for your order **{{orderNumber}}** has been processed. Bank and card refunds can take 5–7 working days to show.",
    buttonText: "View your order",
    buttonLink: "{{link}}",
  },
} satisfies Record<string, EmailDef>;

export type EmailKey = keyof typeof EMAIL_DEFS;
export const EMAIL_KEYS = Object.keys(EMAIL_DEFS) as EmailKey[];
export const isEmailKey = (k: string): k is EmailKey => k in EMAIL_DEFS;

export const EMAIL_LIMITS = { subject: 150, preheader: 200, body: 5000, buttonText: 40, buttonLink: 300 } as const;

/** {{variables}} used in the content that this email can't fill (shown as errors in the editor). */
export function unknownVars(key: EmailKey, c: EmailContent): string[] {
  const allowed = new Set<string>(EMAIL_DEFS[key].vars);
  const found = new Set<string>();
  for (const f of [c.subject, c.preheader, c.body, c.buttonText, c.buttonLink]) for (const m of f.matchAll(/\{\{\s*(\w+)\s*\}\}/g)) found.add(m[1]);
  return [...found].filter((v) => !allowed.has(v));
}

// ---------- Rendering ----------

export type RenderOptions = {
  /** Absolute store address, e.g. https://milletsclub.in (relative links get it in front). */
  siteUrl: string;
  vars: Partial<Record<EmailVar, string>>;
  /** Marketing emails: the customer's own unsubscribe link (shown in the footer). */
  unsubscribeUrl?: string;
};

const BRAND = {
  green: "#2f6b1f",
  greenDark: "#173d0e",
  cream: "#fdf7ec",
  ink: "#2b2a28",
  soft: "#6b665e",
  purple: "#2d0a44",
};

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Every value with a fallback, and link values made absolute. */
function fillVars(o: RenderOptions): Record<string, string> {
  const v: Record<string, string> = { ...o.vars } as Record<string, string>;
  v.storeUrl = o.siteUrl;
  if (!v.name?.trim()) v.name = "there";
  for (const k of Object.keys(VAR_HELP) as EmailVar[]) if (VAR_HELP[k].url && v[k]) v[k] = absolute(v[k], o.siteUrl) ?? o.siteUrl;
  return v;
}

function absolute(href: string, site: string): string | null {
  const safe = safeHref(href);
  if (!safe) return null;
  if (safe.startsWith("/")) return site + safe;
  if (safe.startsWith("#")) return null;
  return safe;
}

/** Text with {{vars}} → HTML-escaped text with the values put in (also escaped). Unknown variables are dropped. */
function textHtml(s: string, v: Record<string, string>) {
  return escapeHtml(s).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => escapeHtml(v[k] ?? ""));
}

/** Plain-text version of a string with variables. */
const textPlain = (s: string, v: Record<string, string>) => s.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => v[k] ?? "");

/** A link address: only link variables may fill it, and the result must be a safe http(s) or store link. */
function linkHref(raw: string, v: Record<string, string>, site: string): string | null {
  const urlVars = new Set(Object.entries(VAR_HELP).filter(([, h]) => h.url).map(([k]) => k));
  let bad = false;
  const filled = raw.trim().replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => {
    if (!urlVars.has(k)) bad = true;
    return v[k] ?? "";
  });
  return bad ? null : absolute(filled, site);
}

const INLINE = /\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+?)\*\*|`([^`\n]+)`|\*([^*\n]+?)\*|(?<![\w])_([^_\n]+?)_(?![\w])/;

function inlineHtml(text: string, v: Record<string, string>, site: string): string {
  let out = "";
  let rest = text;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) { out += textHtml(rest, v); break; }
    if (m.index > 0) out += textHtml(rest.slice(0, m.index), v);
    if (m[1] !== undefined) {
      const href = linkHref(m[2], v, site);
      out += href ? `<a href="${escapeHtml(href)}" style="color:${BRAND.green};font-weight:bold;text-decoration:underline">${inlineHtml(m[1], v, site)}</a>` : inlineHtml(m[1], v, site);
    } else if (m[3] !== undefined) out += `<strong>${inlineHtml(m[3], v, site)}</strong>`;
    else if (m[4] !== undefined) out += `<code style="background:#f4ecd8;border-radius:4px;padding:1px 4px">${textHtml(m[4], v)}</code>`;
    else out += `<em>${inlineHtml(m[5] ?? m[6] ?? "", v, site)}</em>`;
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

function inlinePlain(text: string, v: Record<string, string>, site: string): string {
  return text.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => {
    const h = linkHref(href, v, site);
    return h ? `${textPlain(label, v)} (${h})` : textPlain(label, v);
  }).replace(/\*\*([^*\n]+?)\*\*/g, "$1").replace(/`([^`\n]+)`/g, "$1").replace(/\*([^*\n]+?)\*/g, "$1").replace(/(?<![\w])_([^_\n]+?)_(?![\w])/g, "$1")
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => v[k] ?? "");
}

const P = `margin:0 0 16px;font-size:16px;line-height:1.6;color:${BRAND.ink}`;

function bodyHtml(src: string, v: Record<string, string>, site: string) {
  return parseBlocks(src).map((b) => {
    switch (b.t) {
      case "h": return `<h${b.level} style="margin:8px 0 12px;font-size:${b.level === 2 ? 22 : b.level === 3 ? 19 : 17}px;line-height:1.3;color:${BRAND.greenDark}">${inlineHtml(b.text, v, site)}</h${b.level}>`;
      case "hr": return `<hr style="border:0;border-top:2px dashed #e6d6b0;margin:20px 0">`;
      case "ul":
      case "ol": return `<${b.t} style="margin:0 0 16px;padding-left:24px;font-size:16px;line-height:1.6;color:${BRAND.ink}">${b.items.map((i) => `<li style="margin:0 0 6px">${inlineHtml(i, v, site)}</li>`).join("")}</${b.t}>`;
      case "quote": return `<div style="margin:0 0 16px;padding:12px 16px;border-left:4px solid #d9a521;background:#fbf3df;border-radius:12px;font-size:15px;line-height:1.6;color:${BRAND.soft}">${b.lines.map((l) => inlineHtml(l, v, site)).join("<br>")}</div>`;
      default: return `<p style="${P}">${b.lines.map((l) => inlineHtml(l, v, site)).join("<br>")}</p>`;
    }
  }).join("\n");
}

function bodyText(src: string, v: Record<string, string>, site: string) {
  return parseBlocks(src).map((b) => {
    switch (b.t) {
      case "h": return inlinePlain(b.text, v, site).toUpperCase();
      case "hr": return "----";
      case "ul": return b.items.map((i) => `- ${inlinePlain(i, v, site)}`).join("\n");
      case "ol": return b.items.map((i, n) => `${n + 1}. ${inlinePlain(i, v, site)}`).join("\n");
      case "quote": return b.lines.map((l) => `> ${inlinePlain(l, v, site)}`).join("\n");
      default: return b.lines.map((l) => inlinePlain(l, v, site)).join("\n");
    }
  }).join("\n\n");
}

export const LEGAL_FOOTER = "MM Nutri Foodzee Pvt Ltd, Tiruchengode, Tamil Nadu, India.";

/** Subject, HTML and plain text for one email. */
export function renderEmail(c: EmailContent, o: RenderOptions) {
  const v = fillVars(o);
  const site = o.siteUrl;
  const subject = textPlain(c.subject, v).replace(/\s+/g, " ").trim().slice(0, 200);
  const preheader = textPlain(c.preheader, v).trim();
  const button = c.buttonText.trim() ? { text: textPlain(c.buttonText, v).trim(), href: linkHref(c.buttonLink || "{{storeUrl}}", v, site) ?? site } : null;
  const logo = `${site}/brand/nutri-foodzee-logo.png`;
  const unsub = o.unsubscribeUrl ? absolute(o.unsubscribeUrl, site) : null;

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${BRAND.cream};font-family:Arial,Helvetica,sans-serif">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.cream}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td align="center" style="padding:0 0 16px"><a href="${escapeHtml(site)}"><img src="${escapeHtml(logo)}" width="150" alt="Nutri Foodzee" style="display:block;border:0;height:auto"></a></td></tr>
<tr><td style="background:#ffffff;border-radius:20px;padding:28px 24px;border:1px solid #efe3c8">
${bodyHtml(c.body, v, site)}
${button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 4px"><tr><td style="background:${BRAND.green};border-radius:999px"><a href="${escapeHtml(button.href)}" style="display:inline-block;padding:12px 26px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none">${escapeHtml(button.text)}</a></td></tr></table>` : ""}
</td></tr>
<tr><td style="padding:18px 8px 0;text-align:center;font-size:12px;line-height:1.6;color:${BRAND.soft}">
${escapeHtml(LEGAL_FOOTER)}<br>
${unsub ? `You're getting this because you have a Nutri Foodzee account. <a href="${escapeHtml(unsub)}" style="color:${BRAND.soft};text-decoration:underline">Stop offers and reminders</a>` : `This is a service message about your account or order.`}
</td></tr>
</table></td></tr></table>
</body></html>`;

  const text = [
    bodyText(c.body, v, site),
    button ? `${button.text}: ${button.href}` : "",
    "--",
    LEGAL_FOOTER,
    unsub ? `Stop offers and reminders: ${unsub}` : "",
  ].filter(Boolean).join("\n\n");

  return { subject, preheader, html, text };
}

/** Sample values for previews and test sends. */
export function sampleVars(siteUrl: string): Partial<Record<EmailVar, string>> {
  const out: Partial<Record<EmailVar, string>> = {};
  for (const [k, h] of Object.entries(VAR_HELP) as [EmailVar, (typeof VAR_HELP)[EmailVar]][]) out[k] = h.url ? siteUrl + h.sample : h.sample;
  return out;
}

/** Same wording as the built-in default (ignoring surrounding spaces). */
export function isDefaultContent(key: EmailKey, c: EmailContent) {
  const d = defaultContent(key);
  return (Object.keys(d) as (keyof EmailContent)[]).every((k) => d[k].trim() === c[k].trim());
}

export const defaultContent = (key: EmailKey): EmailContent => {
  const d = EMAIL_DEFS[key];
  return { subject: d.subject, preheader: d.preheader, body: d.body, buttonText: d.buttonText, buttonLink: d.buttonLink };
};
