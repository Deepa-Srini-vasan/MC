/**
 * Live GSTIN lookup on the GST portal through a GST Suvidha Provider (Masters India).
 * Gives the registered legal name, trade name and status, so staff don't have to search
 * services.gst.gov.in by hand. Off until the client's Masters India keys are in .env:
 *
 *   MASTERSINDIA_USERNAME, MASTERSINDIA_PASSWORD, MASTERSINDIA_CLIENT_ID, MASTERSINDIA_CLIENT_SECRET
 *   MASTERSINDIA_USER_GSTIN   the store's own GSTIN (the API asks for it with every lookup)
 *   MASTERSINDIA_TOKEN_URL    optional, default below (from Masters India's docs)
 *   MASTERSINDIA_GSTIN_URL    optional, default below; use their sandbox host while testing
 *
 * Masters India docs (e-invoicing API): token = POST {username, password, client_id, client_secret,
 * grant_type: "password"} → {access_token, expires_in}; details = GET gstinDetails?access_token&user_gstin&gstin
 * → { results: { message: { Gstin, LegalName, TradeName, Status, StateCode, AddrPncd, … }, status, code, errorMessage } }.
 * Their docs show the token address on plain http; we default to https (the password is sent).
 */

export const GST_PORTAL_SEARCH = "https://services.gst.gov.in/services/searchtp";

const TOKEN_URL = () => process.env.MASTERSINDIA_TOKEN_URL || "https://client.mastersindia.co/oauth/access_token";
const GSTIN_URL = () => process.env.MASTERSINDIA_GSTIN_URL || "https://clientbasic.mastersindia.co/gstinDetails";

export type GstinDetails = {
  gstin: string;
  legalName: string;
  tradeName: string | null;
  /** Portal code: ACT = active; CNL cancelled, SUS suspended, INA inactive, PRO provisional… */
  status: string;
  active: boolean;
  stateCode: string | null;
  pincode: string | null;
};

export type GstinLookup =
  | { result: "found"; details: GstinDetails }
  | { result: "not-found"; message: string }
  | { result: "off" } // keys not set: check by hand on the GST portal
  | { result: "error"; message: string }; // provider down or refused: check by hand

export function lookupConfigured() {
  const e = process.env;
  return Boolean(e.MASTERSINDIA_USERNAME && e.MASTERSINDIA_PASSWORD && e.MASTERSINDIA_CLIENT_ID && e.MASTERSINDIA_CLIENT_SECRET && e.MASTERSINDIA_USER_GSTIN);
}

const STATUS_WORDS: Record<string, string> = { ACT: "Active", CNL: "Cancelled", SUS: "Suspended", INA: "Inactive", PRO: "Provisional" };
export const gstStatusLabel = (code: string | null | undefined) => (code ? STATUS_WORDS[code.toUpperCase()] ?? code : "Unknown");

/** Reads the provider's reply. Exported for tests. */
export function parseGstinReply(json: unknown, gstin: string): GstinLookup {
  const r = (json as { results?: { message?: unknown; status?: string; code?: number; errorMessage?: string } } | null)?.results;
  if (!r) return { result: "error", message: "Unexpected reply from the GST lookup service" };
  const m = r.message;
  if (r.status === "Success" && m && typeof m === "object") {
    const d = m as Record<string, unknown>;
    const legal = typeof d.LegalName === "string" ? d.LegalName.trim() : "";
    if (!legal) return { result: "not-found", message: "The GST portal returned no legal name for this GSTIN" };
    const status = typeof d.Status === "string" && d.Status ? d.Status.toUpperCase() : "UNKNOWN";
    const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
    const state = str(d.StateCode);
    return {
      result: "found",
      details: {
        gstin: typeof d.Gstin === "string" ? d.Gstin.toUpperCase() : gstin,
        legalName: legal,
        tradeName: typeof d.TradeName === "string" && d.TradeName.trim() ? d.TradeName.trim() : null,
        status,
        active: status === "ACT",
        stateCode: state ? state.padStart(2, "0") : null,
        pincode: str(d.AddrPncd),
      },
    };
  }
  const msg = (r.errorMessage || "").trim();
  // 3001 / code 204 = "Requested data is not available": no such GSTIN on the portal.
  if (r.code === 204 || /^3001\b/.test(msg) || /not available|invalid gstin/i.test(msg)) {
    return { result: "not-found", message: "The GST portal has no record of this GSTIN" };
  }
  return { result: "error", message: msg || "The GST lookup service did not answer" };
}

let token: { value: string; until: number } | null = null;

async function getToken(fetchImpl: typeof fetch): Promise<string> {
  if (token && token.until > Date.now()) return token.value;
  const e = process.env;
  const res = await fetchImpl(TOKEN_URL(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: e.MASTERSINDIA_USERNAME, password: e.MASTERSINDIA_PASSWORD, client_id: e.MASTERSINDIA_CLIENT_ID, client_secret: e.MASTERSINDIA_CLIENT_SECRET, grant_type: "password" }),
    signal: AbortSignal.timeout(8000),
  });
  const j = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error_description?: string } | null;
  if (!res.ok || !j?.access_token) throw new Error(j?.error_description || `sign-in failed (${res.status})`);
  // Renew a minute early.
  token = { value: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 60) * 1000 };
  return token.value;
}

/** For tests. */
export function resetGstinToken() { token = null; }

/**
 * Looks a GSTIN up on the GST portal. Never throws: when the keys are missing or the service is
 * down it says so, and callers fall back to the manual check.
 */
export async function lookupGstin(gstinRaw: string, fetchImpl: typeof fetch = fetch): Promise<GstinLookup> {
  if (!lookupConfigured()) return { result: "off" };
  const gstin = gstinRaw.trim().toUpperCase();
  try {
    const call = async () => {
      const url = new URL(GSTIN_URL());
      url.searchParams.set("access_token", await getToken(fetchImpl));
      url.searchParams.set("user_gstin", process.env.MASTERSINDIA_USER_GSTIN!.toUpperCase());
      url.searchParams.set("gstin", gstin);
      return fetchImpl(url, { signal: AbortSignal.timeout(10000) });
    };
    let res = await call();
    if (res.status === 401) { token = null; res = await call(); } // expired token: sign in once more
    const json = await res.json().catch(() => null);
    if (!json) return { result: "error", message: `The GST lookup service did not answer (${res.status})` };
    return parseGstinReply(json, gstin);
  } catch (err) {
    return { result: "error", message: `GST lookup failed: ${(err as Error).message}` };
  }
}

/** Plain-words form of a business name for comparing: drops M/s, Pvt Ltd style endings and punctuation. */
export function normaliseBusinessName(name: string) {
  return name
    .toUpperCase()
    .replace(/&/g, " AND ")
    .replace(/[^A-Z0-9 ]+/g, " ")
    .replace(/\bM S\b|\bMESSRS\b/g, " ")
    .replace(/\b(PRIVATE|PVT|LIMITED|LTD|LLP|CO|COMPANY|CORPORATION|CORP|INC|THE|AND)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when the name the business typed matches the portal's legal or trade name. */
export function nameMatches(entered: string, d: Pick<GstinDetails, "legalName" | "tradeName">) {
  const a = normaliseBusinessName(entered);
  if (!a) return false;
  return [d.legalName, d.tradeName].some((n) => {
    const b = n ? normaliseBusinessName(n) : "";
    return Boolean(b) && (a === b || a.includes(b) || b.includes(a));
  });
}
