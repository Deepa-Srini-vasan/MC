import { apiAuth, apiJson } from "@/lib/auth/apiKeys";
import { apiProducts } from "@/lib/auth/apiV1";

export const dynamic = "force-dynamic";

/** GET /api/v1/products (scope products:read). */
export async function GET(req: Request) {
  const a = await apiAuth(req, "products:read");
  if ("error" in a) return a.error;
  return apiJson({ data: await apiProducts() });
}
