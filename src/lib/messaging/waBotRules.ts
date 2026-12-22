import { BUILD_A_BOX } from "@/lib/core/features";

/**
 * WhatsApp menu bot (client questionnaire 8.6 / 8.7), pure rules; tested by src/lib/messaging/waBot.test.ts.
 * A customer who messages the store's WhatsApp number gets a numbered menu: Shop, Track my order, Offers,
 * Bulk / business enquiry, Talk to us. English or Tamil: Tamil when they write in Tamil script or their
 * account language is Tamil. The bot itself is src/lib/messaging/waBot.ts; the webhook src/app/api/whatsapp/webhook/route.ts.
 */

export type BotIntent = "MENU" | "SHOP" | "TRACK" | "OFFERS" | "BULK" | "HUMAN";
export type BotLang = "en" | "ta";

/** Chat threads opened from WhatsApp carry this as their page, so staff replies go back to WhatsApp. */
export const WA_CHAT_PAGE = "whatsapp";
/** Meta's customer-service window: free-text replies are allowed this long after the customer's last message. */
export const WA_SESSION_MS = 24 * 3600_000;

const RULES: [BotIntent, RegExp][] = [
  ["MENU", /^(0|hi+|hey+|hello+|helo|hai|menu|start|help|vanakkam|namaste|good\s*(morning|afternoon|evening)|வணக்கம்|மெனு|உதவி)$/i],
  ["SHOP", /^(1|shop|buy|order|products?|catalog(ue)?|price\s*list|வாங்க|பொருட்கள்|கடை)$/i],
  ["TRACK", /^(2|track|tracking|where\s+is\s+my\s+order|order\s+status|status|my\s+orders?|delivery|ஆர்டர்\s*நிலை|டிராக்|கண்காணி)/i],
  ["OFFERS", /^(3|offers?|discounts?|coupons?|deals?|sale|சலுகை(கள்)?|தள்ளுபடி)$/i],
  ["BULK", /^(4|bulk|wholesale|distributor|dealer|retailer|corporate|business|b2b|மொத்த(ம்|\s*விற்பனை)?|டீலர்)/i],
  ["HUMAN", /^(5|talk|talk\s+to\s+(us|someone|a\s+person|human|staff)|agent|human|person|call\s*me|support|customer\s*care|பேச|மனிதர்|உதவியாளர்)/i],
];

/** What the customer asked for, from a short message ("2", "track", "வணக்கம்"); null for anything else. */
export function botIntent(text: string): BotIntent | null {
  const t = text.trim().replace(/[.!?,]+$/u, "").replace(/\s+/g, " ");
  if (!t || t.length > 40) return null;
  for (const [intent, re] of RULES) if (re.test(t)) return intent;
  return null;
}

/** Tamil when they write in Tamil script, else their account language if it's Tamil, else English. */
export function botLang(text: string, accountLang?: string | null): BotLang {
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  if (/[a-z]{2,}/i.test(text)) return "en"; // they wrote English words
  return accountLang === "ta" ? "ta" : "en"; // a bare number ("2"): their account language
}

const hour12 = (h: number) => `${((h + 11) % 12) + 1} ${h < 12 || h === 24 ? "am" : "pm"}`;
export const hoursText = (open: number, close: number) => `${hour12(open)} – ${hour12(close)}`;

export const BOT_TEXT = {
  en: {
    menu: (site: string) => `Welcome to Nutri Foodzee! Reply with a number:\n1. Shop millet foods\n2. Track my order\n3. Offers\n4. Bulk / business enquiry\n5. Talk to us\n\nOr visit ${site}`,
    notUnderstood: "Sorry, I didn't get that.",
    shop: (site: string) => `Shop all our millet foods: ${site}/c/all\nCombos: ${site}/c/all?combo=1${BUILD_A_BOX ? `\nBuild your own box: ${site}/boxes` : ""}\n\nReply 0 for the menu.`,
    noOrders: (site: string) => `We couldn't find an order for this number. Track any order with its order number: ${site}/track\n\nReply 5 to talk to us.`,
    orderLine: (number: string, status: string, extra: string) => `• ${number}: ${status}${extra}`,
    awb: (courier: string, awb: string) => ` (${courier}, tracking no. ${awb})`,
    orders: (lines: string, site: string) => `Your recent orders:\n${lines}\n\nDetails: ${site}/account\nReply 5 to talk to us.`,
    offers: (lines: string, site: string) => `Today's offers:\n${lines}\n\nSee them all: ${site}/c/all?offer=1`,
    noOffers: (site: string, free: string) => `No special offers right now.${free ? ` Free delivery over ${free} always applies.` : ""}\n\nShop: ${site}/c/all`,
    bulk: (site: string) => `For bulk, distributor, retail or corporate gifting orders, fill in this short form and our sales team will call you: ${site}/business\n\nReply 5 to talk to us now.`,
    humanOpen: (hours: string) => `Thanks! Someone from our team will reply here shortly (we're available ${hours}). Type your question below.`,
    humanClosed: (hours: string) => `Thanks! Our team is available ${hours}. Type your question below and we'll reply here when we're back.`,
    status: { PENDING_PAYMENT: "waiting for payment", COD_CONFIRM: "waiting for your confirmation", CONFIRMED: "confirmed", PACKED: "packed", SHIPPED: "shipped", OUT_FOR_DELIVERY: "out for delivery", DELIVERED: "delivered", CANCELLED: "cancelled", RETURNED: "returned" } as Record<string, string>,
  },
  ta: {
    menu: (site: string) => `நியூட்ரி ஃபுட்ஸீக்கு வரவேற்கிறோம்! ஒரு எண்ணை அனுப்பவும்:\n1. சிறுதானிய உணவுகள் வாங்க\n2. என் ஆர்டர் நிலை\n3. சலுகைகள்\n4. மொத்த / வணிக விசாரணை\n5. எங்களுடன் பேச\n\nஅல்லது ${site} பார்க்கவும்`,
    notUnderstood: "மன்னிக்கவும், புரியவில்லை.",
    shop: (site: string) => `எங்கள் சிறுதானிய உணவுகள்: ${site}/ta/c/all\nகாம்போக்கள்: ${site}/ta/c/all?combo=1${BUILD_A_BOX ? `\nஉங்கள் பெட்டியை உருவாக்க: ${site}/ta/boxes` : ""}\n\nமெனுவுக்கு 0 அனுப்பவும்.`,
    noOrders: (site: string) => `இந்த எண்ணுக்கு ஆர்டர் எதுவும் இல்லை. ஆர்டர் எண் மூலம் கண்காணிக்க: ${site}/ta/track\n\nஎங்களுடன் பேச 5 அனுப்பவும்.`,
    orderLine: (number: string, status: string, extra: string) => `• ${number}: ${status}${extra}`,
    awb: (courier: string, awb: string) => ` (${courier}, கண்காணிப்பு எண் ${awb})`,
    orders: (lines: string, site: string) => `உங்கள் சமீபத்திய ஆர்டர்கள்:\n${lines}\n\nவிவரங்கள்: ${site}/ta/account\nஎங்களுடன் பேச 5 அனுப்பவும்.`,
    offers: (lines: string, site: string) => `இன்றைய சலுகைகள்:\n${lines}\n\nஅனைத்தும்: ${site}/ta/c/all?offer=1`,
    noOffers: (site: string, free: string) => `இப்போது சிறப்புச் சலுகைகள் இல்லை.${free ? ` ${free}க்கு மேல் இலவச டெலிவரி எப்போதும் உண்டு.` : ""}\n\nவாங்க: ${site}/ta/c/all`,
    bulk: (site: string) => `மொத்த, விநியோகஸ்தர், சில்லறை அல்லது நிறுவனப் பரிசு ஆர்டர்களுக்கு, இந்தச் சிறிய படிவத்தை நிரப்பவும்; எங்கள் விற்பனைக் குழு உங்களை அழைக்கும்: ${site}/ta/business\n\nஇப்போதே பேச 5 அனுப்பவும்.`,
    humanOpen: (hours: string) => `நன்றி! எங்கள் குழுவினர் விரைவில் இங்கே பதிலளிப்பார்கள் (நேரம் ${hours}). உங்கள் கேள்வியைக் கீழே தட்டச்சு செய்யவும்.`,
    humanClosed: (hours: string) => `நன்றி! எங்கள் குழு ${hours} வரை கிடைக்கும். உங்கள் கேள்வியைக் கீழே தட்டச்சு செய்யவும்; திரும்பியதும் இங்கே பதிலளிப்போம்.`,
    status: { PENDING_PAYMENT: "பணம் செலுத்தக் காத்திருக்கிறது", COD_CONFIRM: "உங்கள் உறுதிப்படுத்தலுக்குக் காத்திருக்கிறது", CONFIRMED: "உறுதிசெய்யப்பட்டது", PACKED: "பேக் செய்யப்பட்டது", SHIPPED: "அனுப்பப்பட்டது", OUT_FOR_DELIVERY: "டெலிவரிக்குச் செல்கிறது", DELIVERED: "டெலிவரி ஆனது", CANCELLED: "ரத்துசெய்யப்பட்டது", RETURNED: "திருப்பி அனுப்பப்பட்டது" } as Record<string, string>,
  },
} as const;

type OrderForBot = { number: string; status: string; courier: string | null; awb: string | null };

/** "Track my order" reply: up to 3 recent orders with status and tracking number. */
export function trackReply(orders: OrderForBot[], lang: BotLang, site: string) {
  const T = BOT_TEXT[lang];
  if (!orders.length) return T.noOrders(site);
  const lines = orders.slice(0, 3).map((o) => T.orderLine(o.number, T.status[o.status] ?? o.status.toLowerCase().replace(/_/g, " "), o.awb && o.status !== "DELIVERED" ? T.awb(o.courier ?? "courier", o.awb) : "")).join("\n");
  return T.orders(lines, site);
}

/** "Offers" reply from the live automatic offers anyone can use (not first-order-only or tier-only). */
export function offersReply(offers: { label: string; firstOrderOnly: boolean; tiers: string }[], lang: BotLang, site: string, freeAbovePaise = 0) {
  const T = BOT_TEXT[lang];
  const open = offers.filter((o) => !o.tiers.trim() && o.label.trim()).slice(0, 4);
  const free = freeAbovePaise > 0 ? `₹${Math.round(freeAbovePaise / 100).toLocaleString("en-IN")}` : "";
  if (!open.length) return T.noOffers(site, free);
  return T.offers(open.map((o) => `• ${o.label.trim()}${o.firstOrderOnly ? (lang === "ta" ? " (முதல் ஆர்டருக்கு)" : " (first order)") : ""}`).join("\n"), site);
}

/** Meta sends a message again if we were slow to answer; remember recent message ids so the bot replies once. */
export class RecentIds {
  private seen = new Map<string, number>();
  constructor(private ttlMs = 3600_000, private max = 5000) {}
  /** True the first time an id is seen (within ttl). */
  firstTime(id: string, now = Date.now()): boolean {
    for (const [k, at] of this.seen) {
      if (now - at < this.ttlMs && this.seen.size <= this.max) break;
      this.seen.delete(k);
    }
    if (this.seen.has(id)) return false;
    this.seen.set(id, now);
    return true;
  }
}
