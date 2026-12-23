import { cache } from "react";
import { db } from "@/lib/core/db";

/**
 * Store contact details and the announcement bar, edited on Admin → Store info & banner.
 * Stored as text in the Setting table under keys prefixed "content.".
 * The legal entity name (MM Nutri Foodzee Pvt Ltd) is NOT editable here on purpose.
 */

export const BANNER_COLORS = {
  grain: { label: "Golden (millet yellow)", className: "bg-grain-500 text-ink", linkClass: "text-ink underline decoration-2 underline-offset-2" },
  leaf: { label: "Green (brand leaf)", className: "bg-leaf-800 text-grain-100", linkClass: "text-grain-300 underline underline-offset-2" },
  night: { label: "Night purple (footer)", className: "bg-[#2a2148] text-white", linkClass: "text-grain-300 underline underline-offset-2" },
} as const;
export type BannerColor = keyof typeof BANNER_COLORS;

export type StoreContent = {
  phone: string; // as shown to customers, e.g. "+91 98765 43210" or a landline
  whatsapp: string; // 10-digit Indian mobile
  email: string;
  address: string; // the line under the company name
  hours: string; // e.g. "Mon–Sat, 10 am – 6 pm"
  bannerOn: boolean;
  bannerText: string;
  bannerLink: string; // relative path ("/c/all") or https URL; "" for none
  bannerColor: BannerColor;
  // Analytics (loaded on the storefront only after the customer accepts analytics cookies)
  trackingOn: boolean;
  ga4Id: string; // GA4 measurement id, e.g. G-ABC123XYZ; "" for none
  metaPixelId: string; // Meta Pixel id (digits); "" for none
};

// What a new store shows until someone saves Admin → Store info & banner. The contact details are the client's answers in
// docs/client/client-questionnaire-2026-12-13.md (1.3, 1.7, 1.10, 8.1). They gave no pincode or support hours.
export const CONTENT_DEFAULTS: StoreContent = {
  phone: "+91 97905 77015",
  whatsapp: "9790577015",
  email: "innovativefoodstore@gmail.com",
  address: "Y-387, SIDCO Industrial Estate, Opp. Andipalayam, Tiruchengode, Namakkal, Tamil Nadu",
  hours: "",
  bannerOn: false,
  bannerText: "",
  bannerLink: "",
  bannerColor: "grain",
  trackingOn: false,
  ga4Id: "",
  metaPixelId: "",
};

export const CONTENT_KEYS = Object.keys(CONTENT_DEFAULTS) as (keyof StoreContent)[];
export const contentKey = (k: keyof StoreContent) => `content.${k}`;

export function isBannerColor(v: string): v is BannerColor {
  return v in BANNER_COLORS;
}

/** Relative path (not protocol-relative) or an https URL. */
export function isSafeLink(v: string) {
  if (!v) return true;
  if (v.startsWith("/") && !v.startsWith("//") && !v.includes("\\")) return true;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !!u.hostname;
  } catch {
    return false;
  }
}

/** All "content." settings rows, cached per request (store info, banner and the welcome pop-up share one query). */
const contentRows = cache(() => db.setting.findMany({ where: { key: { startsWith: "content." } } }));

/** Cached per request so the header and footer share one query. */
export const getStoreContent = cache(async (): Promise<StoreContent> => {
  const rows = await contentRows();
  const map = new Map(rows.map((r) => [r.key.slice("content.".length), r.value]));
  const text = (k: keyof StoreContent) => {
    const v = map.get(k)?.trim();
    return v ? v : (CONTENT_DEFAULTS[k] as string);
  };
  // Contact details staff cleared and saved stay hidden: a saved blank wins over the default.
  const contact = (k: "phone" | "whatsapp" | "email") => map.get(k)?.trim() ?? CONTENT_DEFAULTS[k];
  const color = map.get("bannerColor") ?? "";
  const link = text("bannerLink");
  return {
    phone: contact("phone"),
    whatsapp: contact("whatsapp"),
    email: contact("email"),
    address: text("address"),
    hours: text("hours"),
    bannerOn: map.get("bannerOn") === "1",
    bannerText: text("bannerText"),
    bannerLink: isSafeLink(link) ? link : "",
    bannerColor: isBannerColor(color) ? color : CONTENT_DEFAULTS.bannerColor,
    trackingOn: map.get("trackingOn") === "1",
    ga4Id: GA4_ID_RE.test(text("ga4Id")) ? text("ga4Id") : "",
    metaPixelId: PIXEL_ID_RE.test(text("metaPixelId")) ? text("metaPixelId") : "",
  };
});

export const GA4_ID_RE = /^G-[A-Z0-9]{4,15}$/;
export const PIXEL_ID_RE = /^\d{8,20}$/;

/** Ids the storefront may load (null when tracking is off or nothing is set). */
export function trackingConfig(c: StoreContent) {
  if (!c.trackingOn || (!c.ga4Id && !c.metaPixelId)) return null;
  return { ga4Id: c.ga4Id || null, pixelId: c.metaPixelId || null };
}

export const telHref = (phone: string) => {
  const d = phone.replace(/[^\d+]/g, "");
  return d ? `tel:${d}` : "";
};
export const waHref = (mobile: string) => (/^\d{10}$/.test(mobile) ? `https://wa.me/91${mobile}` : "");

/* ---------------- Welcome pop-up (first-order coupon) ---------------- */

/** Edited on Admin → Store info & banner → Welcome pop-up; stored as "content.popup.*" settings. */
export type WelcomePopupSettings = {
  on: boolean;
  headline: string;
  text: string;
  couponCode: string;
  image: string; // uploaded picture (/api/media/banners/…) or ""
  delaySeconds: number;
  againAfterDays: number;
};

export const POPUP_DEFAULTS: WelcomePopupSettings = {
  on: false,
  headline: "Welcome to Nutri Foodzee",
  text: "Here’s a little something off your first order.",
  couponCode: "",
  image: "",
  delaySeconds: 8,
  againAfterDays: 7,
};

export const popupKey = (k: keyof WelcomePopupSettings) => `content.popup.${k}`;

export const getWelcomePopup = cache(async (): Promise<WelcomePopupSettings> => {
  const rows = await contentRows();
  const map = new Map(rows.filter((r) => r.key.startsWith("content.popup.")).map((r) => [r.key.slice("content.popup.".length), r.value]));
  const num = (k: "delaySeconds" | "againAfterDays", min: number, max: number) => {
    const n = Number(map.get(k));
    return Number.isInteger(n) && n >= min && n <= max && map.get(k) !== "" ? n : POPUP_DEFAULTS[k];
  };
  const image = map.get("image") ?? "";
  return {
    on: map.get("on") === "1",
    headline: map.get("headline")?.trim() || POPUP_DEFAULTS.headline,
    text: map.get("text")?.trim() ?? POPUP_DEFAULTS.text,
    couponCode: (map.get("couponCode") ?? "").trim().toUpperCase(),
    image: /^\/api\/media\/banners\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(image) ? image : "",
    delaySeconds: num("delaySeconds", 0, 120),
    againAfterDays: num("againAfterDays", 1, 365),
  };
});

/* ---------------- Grievance officer (privacy and consumer complaints) ---------------- */

/**
 * Edited on Admin → Store info & banner → Grievance officer; stored as "content.grievance.*" settings.
 * Shown on the privacy policy, the /privacy-request page and in the footer.
 * TODO(lawyer): confirm what the DPDP Rules and the Consumer Protection (E-Commerce) Rules 2020 require here.
 */
export type GrievanceOfficer = { name: string; designation: string; email: string; phone: string; address: string; hours: string };
export const GRIEVANCE_KEYS = ["name", "designation", "email", "phone", "address", "hours"] as const satisfies readonly (keyof GrievanceOfficer)[];
export const grievanceKey = (k: keyof GrievanceOfficer) => `content.grievance.${k}`;

export const getGrievanceOfficer = cache(async (): Promise<GrievanceOfficer> => {
  const rows = await contentRows();
  const map = new Map(rows.map((r) => [r.key, r.value.trim()]));
  return Object.fromEntries(GRIEVANCE_KEYS.map((k) => [k, map.get(grievanceKey(k)) ?? ""])) as GrievanceOfficer;
});

export const hasGrievanceOfficer = (g: GrievanceOfficer) => !!(g.name && (g.email || g.phone));

/* ---------------- Legal numbers and bank account (invoices, footer, product pages, B2B bank transfer) ---------------- */

/**
 * Edited on Admin → Store info & banner → Legal & bank details; stored as "content.legal.*" settings.
 * GSTIN falls back to the STORE_GSTIN environment variable (the older way to set it), so existing setups keep working.
 */
export type StoreLegal = {
  gstin: string; // 15 characters, checked with validateGstin()
  fssai: string; // 14-digit FSSAI licence or registration number
  bankAccountName: string;
  bankAccount: string;
  bankIfsc: string;
  bankName: string; // bank and branch, e.g. "State Bank of India, Tiruchengode"
};
export const LEGAL_KEYS = ["gstin", "fssai", "bankAccountName", "bankAccount", "bankIfsc", "bankName"] as const satisfies readonly (keyof StoreLegal)[];
export const legalKey = (k: keyof StoreLegal) => `content.legal.${k}`;
/**
 * Used until Admin → Legal & bank details is saved. FSSAI is the client's answer 1.5. The GSTIN they gave (1.4) is left out on
 * purpose: its PAN looks like a proprietor's, not the Pvt Ltd named on invoices. Add it in Admin once the client confirms.
 */
export const LEGAL_DEFAULTS: StoreLegal = { gstin: "", fssai: "12423014000335", bankAccountName: "", bankAccount: "", bankIfsc: "", bankName: "" };
export const LEGAL_ENTITY = "MM Nutri Foodzee Pvt Ltd";

export const FSSAI_RE = /^\d{14}$/;
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const BANK_ACCOUNT_RE = /^\d{9,18}$/;

export const getStoreLegal = cache(async (): Promise<StoreLegal> => {
  const rows = await contentRows();
  const map = new Map(rows.map((r) => [r.key, r.value.trim()]));
  const v = Object.fromEntries(LEGAL_KEYS.map((k) => [k, map.get(legalKey(k)) ?? LEGAL_DEFAULTS[k]])) as StoreLegal;
  if (!v.gstin) v.gstin = process.env.STORE_GSTIN?.trim().toUpperCase() || "";
  if (!v.bankAccountName && v.bankAccount) v.bankAccountName = LEGAL_ENTITY;
  return v;
});

/** True once customers paying by bank transfer can be shown a complete account. */
export const hasBankDetails = (l: StoreLegal) => !!(l.bankAccount && l.bankIfsc && l.bankName);
