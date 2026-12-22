import type { Instrumentation } from "next";

/**
 * Runs once when the server starts. The store works in India time: dates printed on admin pages, invoices and emails
 * with toLocaleString() follow the server's time zone, so a host set to UTC would show times 5½ hours early. Setting
 * TZ here fixes that on any host. Date maths elsewhere uses UTC-based IST helpers (src/lib/core/ist.ts) and is
 * unaffected; India has no daylight saving, so day and month arithmetic is unchanged.
 */
export function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") process.env.TZ = "Asia/Kolkata";
}

/** Next.js calls this for every uncaught server error (pages, server actions, route handlers). */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const { reportError } = await import("@/lib/core/monitor");
  await reportError(err, {
    where: `${context.routerKind} ${context.routeType}`,
    route: context.routePath,
    method: request.method,
    path: request.path.split("?")[0],
    digest: (err as { digest?: string })?.digest,
  });
};
