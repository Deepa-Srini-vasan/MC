import { cookies, headers } from "next/headers";
import { CONSENT_COOKIE } from "@/lib/marketing/analytics";
import { decodeAttribution, orderUtmFields, UTM_COOKIE } from "@/lib/marketing/utm";

/**
 * Campaign fields for an order placed by the customer in this request (website or B2B portal),
 * from the mc_utm cookie set by src/middleware.ts. Click-id flags and the referring host are only
 * kept when the customer accepted analytics cookies. Never call this for staff-entered orders.
 */
export async function orderAttributionFromCookie() {
  try {
    const jar = await cookies();
    const consent = jar.get(CONSENT_COOKIE)?.value === "analytics";
    return { ...orderUtmFields(decodeAttribution(jar.get(UTM_COOKIE)?.value), consent), adMatch: consent ? await adMatchNow(jar) : null };
  } catch {
    return { ...orderUtmFields(null, false), adMatch: null };
  }
}

export type OrderUtm = Awaited<ReturnType<typeof orderAttributionFromCookie>>;

/** Meta cookies, IP and browser for the Conversions API (src/lib/marketing/metaCapi.ts). Only called with analytics consent. */
async function adMatchNow(jar: Awaited<ReturnType<typeof cookies>>) {
  // Nothing is kept unless the Conversions API is switched on.
  if (!process.env.META_CAPI_TOKEN) return null;
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || undefined;
  const v = { fbp: jar.get("_fbp")?.value, fbc: jar.get("_fbc")?.value, ip, ua: h.get("user-agent")?.slice(0, 500) || undefined };
  return JSON.stringify(v);
}
