import { currentUser, readSession } from "@/lib/auth/auth";
import { redirectTo } from "@/lib/core/http";
import { limitKey } from "@/lib/core/rateLimit";
import { buildExport, countRecentExports, logExport } from "@/lib/core/privacy";
import { EXPORTS_PER_DAY, isSessionFresh } from "@/lib/core/privacyRules";

export const dynamic = "force-dynamic";

/**
 * "Download my data" (POST from /account/privacy). Needs a sign-in or fresh code from the last
 * 15 minutes, is limited to EXPORTS_PER_DAY a day, is logged as a DataRequest and is never cached.
 * Nothing personal goes in a URL: errors go back to the page with a short code only.
 */
export async function POST(req: Request) {
  // Same-site form posts only (the session cookie is SameSite=Lax; this is a second check).
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) return new Response("Not allowed", { status: 403 });
  const [s, user] = await Promise.all([readSession(), currentUser()]);
  if (!s || !user || user.role !== "CUSTOMER") return redirectTo("/login?next=/account/privacy");
  if (!isSessionFresh(s.iat, new Date())) return redirectTo("/account/privacy?export=again#export");
  const since = new Date(Date.now() - 86_400_000);
  if ((await countRecentExports(user.id, since)) >= EXPORTS_PER_DAY || limitKey("privacyExport", user.id)) return redirectTo("/account/privacy?export=limit#export");

  const data = await buildExport(user.id);
  await logExport(user.id, { source: "CUSTOMER", actor: "customer" });
  const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="nutri-foodzee-my-data-${day}.json"`,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
