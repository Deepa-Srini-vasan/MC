import { apiAuth, apiJson } from "@/lib/auth/apiKeys";
import { apiStock } from "@/lib/auth/apiV1";

export const dynamic = "force-dynamic";

/** GET /api/v1/stock (scope stock:read): sellable units per SKU. */
export async function GET(req: Request) {
  const a = await apiAuth(req, "stock:read");
  if ("error" in a) return a.error;
  return apiJson({ data: await apiStock(), as_of: new Date().toISOString() });
}
