import { CONSENT_COOKIE } from "@/lib/marketing/analytics";
import { UTM_COOKIE, UTM_MAX_AGE } from "@/lib/marketing/utm";
import { LOCALE_COOKIE, LOCALE_HINT_COOKIE } from "@/i18n/config";

/**
 * Every cookie and browser-storage item the store sets: the single source for the table on the
 * privacy policy (/policies/privacy#cookies). When you add a cookie or a localStorage key, add it here.
 * Names used in code come from these constants (or the modules imported above) so the list can't drift.
 * Legal text stays English (like the policies themselves).
 */
export const SESSION_COOKIE = "nfz_session";
export const STAFF_2FA_COOKIE = "nfz_2fa_pending";
export const TRACK_COOKIE = "nfz_track";
/** Guest checkout: the orders this browser placed without logging in, so it can pay for and track them (src/lib/orders/guestOrders.ts). */
export const GUEST_ORDERS_COOKIE = "nfz_guest_orders";
export const GUEST_ORDERS_MAX_AGE = 30 * 86_400;
/** Partner share link /r/<code>: the code to fill in at checkout (src/app/r/[code]/route.ts). */
export const PARTNER_CODE_COOKIE = "mc_code";
export const PARTNER_CODE_MAX_AGE = 7 * 86_400;
/** Store chat widget: a random key for the visitor's chat (src/lib/messaging/chat.ts). */
export const CHAT_COOKIE = "mc_chat";
export const CHAT_COOKIE_MAX_AGE = 90 * 86_400;

export type CookieKind = "Essential" | "Preference" | "Analytics";
export type StoredItem = { name: string; kind: CookieKind; storage: "Cookie" | "Browser storage"; purpose: string; duration: string; setBy: string };

const days = (sec: number) => `${Math.round(sec / 86_400)} days`;

export const COOKIE_LIST: StoredItem[] = [
  { name: SESSION_COOKIE, kind: "Essential", storage: "Cookie", purpose: "Keeps you signed in (customers and staff). Holds a signed id, not your details.", duration: "30 days", setBy: "Nutri Foodzee" },
  { name: STAFF_2FA_COOKIE, kind: "Essential", storage: "Cookie", purpose: "Staff sign-in only: remembers the password step while the authenticator code is entered.", duration: "5 minutes", setBy: "Nutri Foodzee" },
  { name: TRACK_COOKIE, kind: "Essential", storage: "Cookie", purpose: "Remembers the order you looked up on the Track page, so your phone number is not put in the page address.", duration: "1 hour", setBy: "Nutri Foodzee" },
  { name: GUEST_ORDERS_COOKIE, kind: "Essential", storage: "Cookie", purpose: "Only if you order without logging in: lets this browser pay for and track those orders. Holds order ids, not your details.", duration: days(GUEST_ORDERS_MAX_AGE), setBy: "Nutri Foodzee" },
  { name: CONSENT_COOKIE, kind: "Essential", storage: "Cookie", purpose: "Remembers your cookie banner choice (analytics or essential only).", duration: "6 months", setBy: "Nutri Foodzee" },
  { name: LOCALE_COOKIE, kind: "Preference", storage: "Cookie", purpose: "Remembers the language you chose (English, Tamil or Hindi).", duration: "1 year", setBy: "Nutri Foodzee" },
  { name: LOCALE_HINT_COOKIE, kind: "Preference", storage: "Cookie", purpose: "Remembers that you closed the language suggestion.", duration: "1 year", setBy: "Nutri Foodzee" },
  { name: PARTNER_CODE_COOKIE, kind: "Essential", storage: "Cookie", purpose: "After you open a partner's discount link, remembers that discount code so checkout can fill it in for you. You can remove the code at checkout.", duration: days(PARTNER_CODE_MAX_AGE), setBy: "Nutri Foodzee" },
  { name: CHAT_COOKIE, kind: "Essential", storage: "Cookie", purpose: "Only after you send a chat message: a random key so you can see your chat with us as you move around the store. Holds no personal details.", duration: days(CHAT_COOKIE_MAX_AGE), setBy: "Nutri Foodzee" },
  { name: UTM_COOKIE, kind: "Essential", storage: "Cookie", purpose: "Which campaign link brought you here (e.g. utm_source=whatsapp), credited to your order. Ad-click flags and the referring site are kept only if you accept analytics.", duration: days(UTM_MAX_AGE), setBy: "Nutri Foodzee" },
  { name: "_ga, _ga_*", kind: "Analytics", storage: "Cookie", purpose: "Google Analytics: counts visits and popular pages and products. Only after you choose “Accept analytics”.", duration: "Up to 2 years", setBy: "Google" },
  { name: "_fbp, _fbc", kind: "Analytics", storage: "Cookie", purpose: "Meta Pixel: measures visits from Facebook and Instagram ads. Only after you choose “Accept analytics”.", duration: "Up to 90 days", setBy: "Meta" },
  { name: "nfz_cart_v1", kind: "Essential", storage: "Browser storage", purpose: "Your cart on this device.", duration: "Until you clear it", setBy: "Nutri Foodzee" },
  { name: "nfz_wishlist_v1", kind: "Preference", storage: "Browser storage", purpose: "Wishlist hearts tapped before signing in (moved to your account when you sign in).", duration: "Until you clear it", setBy: "Nutri Foodzee" },
  { name: "nfz_recent_v1, mc_compare_v1", kind: "Preference", storage: "Browser storage", purpose: "Recently viewed products and your compare list.", duration: "Until you clear it", setBy: "Nutri Foodzee" },
  { name: "mc_welcome_popup, nfz_qa_helpful_v1", kind: "Preference", storage: "Browser storage", purpose: "That you have seen the welcome offer, and which answers you marked helpful.", duration: "Until you clear it", setBy: "Nutri Foodzee" },
  { name: "mc_tracked_*", kind: "Analytics", storage: "Browser storage", purpose: "Stops a purchase being counted twice in analytics. Only with analytics consent.", duration: "Until you clear it", setBy: "Nutri Foodzee" },
  { name: "mc_chat_v1", kind: "Essential", storage: "Browser storage", purpose: "Only after you use the chat: when you last wrote and the last reply you saw, so the chat button can show a new reply.", duration: "Until you clear it", setBy: "Nutri Foodzee" },
  { name: "nfz_b2b_sheet_v1", kind: "Essential", storage: "Browser storage", purpose: "Business buyers: the unsent bulk order sheet.", duration: "Until you clear it", setBy: "Nutri Foodzee" },
];
