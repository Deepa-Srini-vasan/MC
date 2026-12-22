import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { limitKey } from "@/lib/core/rateLimit";
import { hashKey, isApiScope, keyFromHeaders, parseList, type ApiScope } from "@/lib/auth/apiRules";

export * from "@/lib/auth/apiRules";

/**
 * Checks the API key on a /api/v1 request. Returns the key, or a JSON error response:
 * 401 no or unknown key, 403 revoked or missing the scope, 429 over 120 requests a minute per key.
 */
export async function apiAuth(req: Request, scope: ApiScope): Promise<{ key: { id: string; name: string } } | { error: NextResponse }> {
  const raw = keyFromHeaders(req.headers);
  if (!raw) return { error: apiError(401, "missing_key", "Send your API key as: Authorization: Bearer nfz_…") };
  const key = await db.apiKey.findUnique({ where: { keyHash: hashKey(raw) } });
  if (!key) return { error: apiError(401, "invalid_key", "This API key isn't valid.") };
  if (key.revokedAt) return { error: apiError(403, "revoked_key", "This API key was revoked.") };
  if (!parseList(key.scopes, isApiScope).includes(scope)) return { error: apiError(403, "missing_scope", `This key can't read this. It needs the ${scope} permission.`) };
  const wait = limitKey("api", key.id);
  if (wait) return { error: NextResponse.json({ error: { code: "rate_limited", message: `Too many requests. Wait ${wait} seconds.` } }, { status: 429, headers: { "Retry-After": String(wait) } }) };
  // "Last used" to the minute is enough, and saves a write on every request.
  if (!key.lastUsedAt || Date.now() - +key.lastUsedAt > 60_000) await db.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  return { key: { id: key.id, name: key.name } };
}

export const apiError = (status: number, code: string, message: string) =>
  NextResponse.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });

export const apiJson = (data: unknown) => NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
