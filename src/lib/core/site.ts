/** Public address of the store, used in WhatsApp/SMS links. Set SITE_URL in production. */
export const siteUrl = () => (process.env.SITE_URL || "http://localhost:3000").replace(/\/$/, "");
export const BRAND = "Nutri Foodzee";
